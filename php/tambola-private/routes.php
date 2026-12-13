<?php
declare(strict_types=1);

function requestBody(): array
{
    $raw = file_get_contents('php://input', false, null, 0, 1048577);
    if ($raw === false || strlen($raw) > 1048576) fail(413, 'Request is too large.');
    if ($raw === '') return [];
    try {
        $body = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($body) || !str_starts_with(ltrim($raw), '{')) fail(400, 'Expected a JSON object.');
        return $body;
    } catch (JsonException) {
        fail(400, 'Invalid JSON request.');
    }
}

function routeApi(string $method, string $path): never
{
    $body = in_array($method, ['POST', 'PATCH', 'PUT'], true) ? requestBody() : [];
    switch ($method . ' ' . $path) {
        case 'GET /api/health':
            row('SELECT setting_key FROM site_settings LIMIT 1');
            respond(['ok' => true, 'service' => 'tambolawin-api', 'timestamp' => iso(stamp())]);
        case 'GET /api/public/settings':
            respond(['settings' => supportSettings()]);
        case 'GET /api/public/winners':
            $claims = rows('SELECT c.id, c.prize_label, c.payout_amount, c.claimed_at, u.full_name AS winner_name, r.title AS room_title
                FROM prize_claims c JOIN users u ON u.id = c.user_id JOIN contest_rooms r ON r.id = c.room_id
                ORDER BY c.id DESC LIMIT 20');
            respond(['winners' => array_map(static function (array $row): array {
                $row['payout_amount'] = (float) $row['payout_amount'];
                return dates($row, ['claimed_at']);
            }, $claims)]);
        case 'POST /api/auth/register':
            limitRequests('registration', 20, 900);
            $hash = passwordDigest(passwordInput($body['password'] ?? null));
            respond(atomic(fn () => playerSession(createPlayer($body, $hash))), 201);
        case 'POST /api/auth/login':
            respond(authLogin($body));
        case 'POST /api/admin/login':
            respond(authLogin($body, true));
        case 'POST /api/auth/forgot-password':
            respond(resetPassword($body, true));
        case 'POST /api/auth/reset-password':
            respond(resetPassword($body, false));
        case 'POST /api/auth/google':
            [$answer, $status] = googleSignIn($body);
            respond($answer, $status);
        case 'GET /api/rooms':
            $user = requireRole('player', true);
            tickDraws();
            respond(['rooms' => listRooms((int) ($user['id'] ?? 0))]);
    }

    if (str_starts_with($path, '/api/admin/')) {
        requireRole('admin');
        routeAdmin($method, $path, $body);
    }
    if (!preg_match('~^/api/(rooms|wallet|support|auth)/|^/api/(wallet|support)$~D', $path)) fail(404, 'API route not found.');
    $user = requireRole('player');
    $id = (int) $user['id'];
    switch ($method . ' ' . $path) {
        case 'GET /api/auth/me':
            respond(playerProfile($user));
        case 'PATCH /api/auth/currency':
            $currency = strtoupper(inputText($body, 'currency', '', 3));
            if (!in_array($currency, ['INR', 'USD', 'AED', 'GBP', 'EUR'], true)) fail(400, 'Invalid currency.');
            sql('UPDATE users SET preferred_currency = ? WHERE id = ?', [$currency, $id]);
            respond(['preferred_currency' => $currency, 'user' => userView(walletUser($id))]);
        case 'GET /api/wallet':
            respond(walletView($user));
        case 'POST /api/wallet/deposit':
            respond(submitDeposit($id, $body), 201);
        case 'POST /api/wallet/withdraw/quote':
            respond(['quote' => usdtQuote($id, $body)]);
        case 'POST /api/wallet/withdraw':
            respond(submitWithdrawal($user, $body), 201);
        case 'GET /api/support':
            respond(['tickets' => supportTickets($id)]);
        case 'POST /api/support':
            respond(['ticket' => openSupportTicket($id, $body)], 201);
    }
    if (preg_match('~^/api/rooms/([0-9]+)(?:/(buy|claim|tickets/([0-9]+)/daub))?$~D', $path, $parts)) {
        $room = integer($parts[1]);
        $action = $parts[2] ?? '';
        if ($method === 'GET' && $action === '') {
            tickDraws($room);
            respond(roomWithHistory($room, $id));
        }
        if ($method === 'POST') {
            if ($action === 'buy') {
                [$result, $status] = buyTickets($room, $id, $body);
                respond($result, $status);
            }
            if ($action === 'claim') respond(claimPrize($room, $id, $body), 201);
            if (isset($parts[3])) respond(daubTicket($room, integer($parts[3]), $id, $body));
        }
    }
    fail(404, 'API route not found.');
}

function routeAdmin(string $method, string $path, array $body): never
{
    if ($method !== 'GET' && in_array($path, ['/api/admin/contest-finance', '/api/admin/room-transactions'], true)) {
        header('Allow: GET');
        fail(405, 'Contest finance is read-only.');
    }
    switch ($method . ' ' . $path) {
        case 'GET /api/admin/overview':
            respond(['stats' => adminSummary()]);
        case 'GET /api/admin/rooms':
            tickDraws();
            respond(['rooms' => listRooms(0, true), 'automation' => automationDetails()]);
        case 'POST /api/admin/rooms':
            respond(['room' => createRoom($body)], 201);
        case 'PUT /api/admin/rooms/automation':
        case 'POST /api/admin/rooms/automation':
            if (!is_bool($body['enabled'] ?? null)) fail(400, 'Send a boolean enabled setting.');
            respond(roomAutomation($body['enabled']));
        case 'GET /api/admin/users':
            $users = rows('SELECT u.*,
                (SELECT COUNT(*) FROM tickets t WHERE t.user_id = u.id) AS tickets_count,
                (SELECT COUNT(*) FROM users r WHERE r.referred_by_user_id = u.id) AS referrals_count FROM users u ORDER BY id DESC');
            respond(['users' => array_map(userView(...), $users)]);
        case 'GET /api/admin/finance':
            respond(adminFinance());
        case 'GET /api/admin/contest-finance':
            respond(['rooms' => contestFinanceRooms(financePeriod($_GET))]);
        case 'GET /api/admin/room-transactions':
            respond(roomTransactions(isset($_GET['before']) ? integer($_GET['before']) : null, financePeriod($_GET)));
        case 'POST /api/admin/merchants':
            respond(['merchant' => saveMerchant($body)], 201);
        case 'POST /api/admin/merchants/selection':
            respond(['merchant' => selectMerchant(isset($body['merchant_id']) ? integer($body['merchant_id']) : null)]);
        case 'GET /api/admin/support':
            respond(['tickets' => supportTickets()]);
        case 'GET /api/admin/settings':
            respond(['settings' => supportSettings()]);
        case 'PUT /api/admin/settings':
        case 'POST /api/admin/settings':
            respond(['settings' => supportSettings($body)]);
    }
    if (!preg_match('~^/api/admin/(rooms|users|merchants|transactions|support)/([0-9]+)(?:/([a-z-]+))?$~D', $path, $parts)) {
        fail(404, 'Admin API route not found.');
    }
    $id = integer($parts[2]);
    switch ("$method $parts[1]/" . ($parts[3] ?? '')) {
        case 'PATCH rooms/':
            respond(['room' => amendRoom($id, $body)]);
        case 'POST rooms/action':
            respond(['room' => roomAction($id, strtoupper(inputText($body, 'action', '', 20)))]);
        case 'DELETE rooms/':
            deleteRoom($id);
            respond(['deleted' => true]);
        case 'PATCH users/status':
            respond(['user' => setUserStatus($id, $body)]);
        case 'POST users/adjust-wallet':
            respond(['user' => adjustWallet($id, $body)]);
        case 'PATCH merchants/':
            respond(['merchant' => saveMerchant($body, $id)]);
        case 'PATCH merchants/toggle':
            respond(['merchant' => toggleMerchant($id)]);
        case 'DELETE merchants/':
            if (!sql('DELETE FROM payment_merchants WHERE id = ?', [$id])->rowCount()) fail(404, 'Merchant not found.');
            respond(['deleted' => true]);
        case 'POST transactions/decision':
            respond(['transaction' => decideWalletTransaction($id, $body)]);
        case 'PATCH support/':
            respond(['ticket' => updateSupportTicket($id, $body)]);
        default:
            fail(404, 'Admin API route not found.');
    }
}
