<?php
declare(strict_types=1);

function adminSummary(): array
{
    $stats = row("SELECT (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM contest_rooms WHERE status = 'LIVE') AS live_rooms,
        (SELECT COALESCE(SUM(tickets_sold), 0) FROM contest_rooms) AS total_tickets_sold,
        (SELECT COALESCE(SUM(payout_amount), 0) FROM prize_claims) AS total_prize_payouts,
        (SELECT COUNT(*) FROM wallet_transactions WHERE txn_type = 'DEPOSIT' AND status = 'PENDING') AS pending_deposits,
        (SELECT COUNT(*) FROM wallet_transactions WHERE txn_type = 'WITHDRAWAL' AND status = 'PENDING') AS pending_withdrawals,
        (SELECT COUNT(*) FROM support_tickets WHERE status <> 'RESOLVED') AS open_support_tickets");
    $finance = row("SELECT COALESCE(SUM(r.total_collection), 0) AS total_ticket_collection,
        COALESCE(SUM(r.merchant_commission), 0) AS total_merchant_commission, COALESCE(SUM(r.prize_pool), 0) AS total_prize_pool,
        COALESCE(SUM(r.refunded_amount), 0) AS total_ticket_refunds, COALESCE(SUM(p.paid), 0) AS total_prizes_distributed,
        COALESCE(SUM(CASE WHEN r.status IN ('UPCOMING','LIVE','PAUSED') THEN r.prize_pool - COALESCE(p.paid,0) ELSE 0 END), 0) AS total_pending_prizes,
        COALESCE(SUM(CASE WHEN r.status = 'COMPLETED' THEN r.prize_pool - COALESCE(p.paid,0) ELSE 0 END), 0) AS total_unclaimed_prizes
        FROM contest_rooms r LEFT JOIN (SELECT room_id, SUM(payout_amount) AS paid FROM prize_claims GROUP BY room_id) p ON r.id = p.room_id WHERE r.dynamic_prizes = 1");
    return array_map(static fn ($value) => $value + 0, $stats + $finance);
}

function adminFinance(): array
{
    $merchants = paymentMerchants(true);
    $selected = activeMerchants($merchants, setting('payment_config'));
    $activity = rows('SELECT w.*, u.full_name, u.email FROM wallet_transactions w JOIN users u ON w.user_id = u.id ORDER BY w.id DESC LIMIT 80');
    return ['merchants' => $merchants,
        'selected_merchants' => ['upi' => $selected['upi']['id'] ?? null, 'usdt' => $selected['usdt']['id'] ?? null],
        'transactions' => array_map(transactionView(...), $activity)];
}

// Both reports take the same half-open UTC interval. The UI selects periods in IST.
function financePeriod(array $query): array
{
    if (!isset($query['from']) && !isset($query['to'])) return [];
    $bounds = [];
    foreach (['from', 'to'] as $key) {
        $value = $query[$key] ?? null;
        $format = 'Y-m-d\TH:i:s.v\Z';
        if (!is_string($value) || !preg_match('/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/D', $value)) {
            fail(400, 'Invalid report period.');
        }
        $date = DateTimeImmutable::createFromFormat($format, $value, new DateTimeZone('UTC'));
        if (!$date || $date->format($format) !== $value) fail(400, 'Invalid report period.');
        $bounds[] = $date->format('Y-m-d H:i:s.v');
    }
    if ($bounds[0] >= $bounds[1]) fail(400, 'Invalid report period.');
    return $bounds;
}

// Reporting must never run the draw scheduler or update a room.
function contestFinanceRooms(array $period): array
{
    $rooms = rows('SELECT r.id, r.title, r.room_code, r.status, r.starts_at, r.total_collection,
        r.merchant_commission, r.prize_pool, r.refunded_amount,
        COALESCE((SELECT SUM(payout_amount) FROM prize_claims WHERE room_id = r.id), 0) AS prizes_paid
        FROM contest_rooms r WHERE r.dynamic_prizes = 1'
        . ($period ? ' AND r.starts_at >= ? AND r.starts_at < ?' : '')
        . ' ORDER BY r.starts_at DESC, r.id DESC', $period);
    return array_map(static fn (array $room) => dates($room, ['starts_at']), $rooms);
}

function roomTransactions(?int $before, array $period = []): array
{
    $params = $period;
    if ($before !== null) $params[] = $before;
    $history = rows("SELECT w.id, w.txn_type, w.amount, w.merchant_commission, w.created_at,
        w.reference_code, r.room_code, u.full_name FROM wallet_transactions w JOIN users u ON u.id = w.user_id
        LEFT JOIN contest_rooms r ON r.id = w.room_id WHERE w.txn_type IN ('TICKET_BUY','TICKET_REFUND','PRIZE_WIN')"
        . ($period ? ' AND w.created_at >= ? AND w.created_at < ?' : '')
        . ($before !== null ? ' AND w.id < ?' : '') . ' ORDER BY w.id DESC LIMIT 51', $params);
    return ['transactions' => array_map(transactionView(...), array_slice($history, 0, 50)),
        'next_before' => count($history) > 50 ? $history[49]['id'] : null];
}

function setUserStatus(int $id, array $body): array
{
    $status = strtoupper(inputText($body, 'status', '', 20));
    if (!in_array($status, ['ACTIVE', 'SUSPENDED'], true)) fail(400, 'Invalid user status.');
    if (!row('SELECT id FROM users WHERE id = ?', [$id])) fail(404, 'User not found.');
    sql('UPDATE users SET status = ? WHERE id = ?', [$status, $id]);
    return ['id' => $id, 'status' => $status];
}

function adjustWallet(int $id, array $body): array
{
    $bucket = strtoupper(inputText($body, 'bucket', 'DEPOSIT', 20));
    $field = ['DEPOSIT' => 'deposit_balance', 'WINNING' => 'winning_balance'][$bucket] ?? null;
    $value = $body['amount'] ?? null;
    if (!$field || !is_numeric($value)) fail(400, 'Enter a wallet bucket and non-zero amount.');
    $subtract = (float) $value < 0;
    $cents = amount(abs((float) $value), 1);
    $note = inputText($body, 'note', 'Admin wallet adjustment', 400);
    return atomic(function () use ($id, $bucket, $field, $subtract, $cents, $note): array {
        $user = row('SELECT * FROM users WHERE id = ? FOR UPDATE', [$id]);
        if (!$user) fail(404, 'User not found.');
        $new = paise($user[$field]) + ($subtract ? -$cents : $cents);
        if ($new < 0) fail(400, 'The resulting balance cannot be negative.');
        sql("UPDATE users SET $field = ? WHERE id = ?", [money($new), $id]);
        walletEntry($id, 'ADMIN_ADJUST', $cents, $bucket, ($subtract ? '-' : '+') . money($cents) . ' ' . $note);
        return ['id' => $id] + walletBalances(row('SELECT * FROM users WHERE id = ?', [$id]));
    });
}

function saveMerchant(array $body, ?int $id = null): array
{
    return atomic(function () use ($body, $id): array {
        $existing = $id ? row('SELECT * FROM payment_merchants WHERE id = ? FOR UPDATE', [$id]) : null;
        if ($id && !$existing) fail(404, 'Merchant not found.');
        $values = $body + ($existing ?? []);
        $provider = inputText($values, 'provider', '', 120);
        $name = inputText($values, 'merchant_name', '', 160);
        $destination = inputText($values, 'upi_or_address', '', 200);
        $key = inputText($body, 'api_key', '', 400);
        $masked = $key !== '' ? '••••' . substr($key, -4) : ($existing['api_key_masked'] ?? null);
        if ($provider === '' || $name === '') fail(400, 'A provider and merchant name are required.');
        if ($provider === 'USDT_BEP20' ? !preg_match('/^0x[0-9a-f]{40}$/Di', $destination)
            : !preg_match('/^[a-z0-9._-]+@[a-z0-9.-]+$/Di', $destination)) {
            fail(400, 'Enter a valid UPI ID or BEP20 address for this provider.');
        }
        if ($id === null) {
            $id = insert('INSERT INTO payment_merchants (provider, merchant_name, upi_or_address, api_key_masked) VALUES (?, ?, ?, ?)',
                [$provider, $name, $destination, $masked]);
        } else {
            sql('UPDATE payment_merchants SET provider = ?, merchant_name = ?, upi_or_address = ?, api_key_masked = ? WHERE id = ?',
                [$provider, $name, $destination, $masked, $id]);
        }
        return merchantView(row('SELECT * FROM payment_merchants WHERE id = ?', [$id]));
    });
}

function selectMerchant(?int $id): array
{
    return atomic(function () use ($id): array {
        $config = lockSetting('payment_config');
        $merchants = rows('SELECT * FROM payment_merchants WHERE is_active = 1 ORDER BY id FOR UPDATE');
        $lookup = array_column($merchants, null, 'id');
        if ($id !== null) {
            $merchant = $lookup[$id] ?? null;
            if (!$merchant) fail(409, 'Enable this merchant before selecting it.');
        } else {
            $upi = array_values(array_filter($merchants, static fn (array $m) => $m['provider'] !== 'USDT_BEP20'));
            if (!$upi) fail(409, 'Enable a UPI gateway before rotating.');
            $selected = activeMerchants($upi, $config)['upi'];
            $index = array_search($selected['id'], array_column($upi, 'id'), true);
            $merchant = $upi[($index + 1) % count($upi)];
        }
        $type = $merchant['provider'] === 'USDT_BEP20' ? 'usdt' : 'upi';
        $config["active_{$type}_merchant_id"] = (int) $merchant['id'];
        putSetting('payment_config', $config);
        return merchantView($merchant);
    });
}

function toggleMerchant(int $id): array
{
    return atomic(function () use ($id): array {
        if (!sql('UPDATE payment_merchants SET is_active = NOT is_active WHERE id = ?', [$id])->rowCount()) fail(404, 'Merchant not found.');
        return merchantView(row('SELECT * FROM payment_merchants WHERE id = ?', [$id]));
    });
}

function telegramHandle(string $value): string
{
    $cleaned = trim($value);
    $cleaned = preg_replace('~^(?:https?://)?(?:t|telegram)\.me/(?:s/)?~i', '', $cleaned);
    $cleaned = preg_replace('~[?#].*$~', '', $cleaned);
    return trim(ltrim($cleaned, '@/'), '/');
}

function resolveSupportSettings(array $stored): array
{
    $savedByAdmin = !empty($stored['saved_by_admin']);
    unset($stored['saved_by_admin']);
    $settings = $stored + ['whatsapp_enabled' => true, 'whatsapp_number' => '919876543210', 'telegram_enabled' => true,
        'telegram_handle' => 'tambola_win', 'mega_jackpot_text' => 'Live Tambola contests'];
    $handle = telegramHandle($settings['telegram_handle']);
    // Upgrade the previous support pair until the next admin save persists explicit settings.
    if (!$savedByAdmin && strtolower($handle) === 'tambola_pro') {
        $handle = 'tambola_win';
        if (preg_match('/^\+?\d{7,15}$/D', $settings['whatsapp_number'])) $settings['whatsapp_enabled'] = true;
    }
    $settings['telegram_handle'] = $handle ?: 'tambola_win';
    return $settings;
}

function supportSettings(?array $body = null): array
{
    if ($body === null) return resolveSupportSettings(setting('support_widgets'));
    $fields = ['whatsapp_enabled', 'whatsapp_number', 'telegram_enabled', 'telegram_handle', 'mega_jackpot_text'];
    if (!array_intersect($fields, array_keys($body))) fail(400, 'No settings fields were received.');
    return atomic(function () use ($body): array {
        $current = resolveSupportSettings(lockSetting('support_widgets'));
        $rawWhatsapp = inputText($body, 'whatsapp_number', (string) ($current['whatsapp_number'] ?? '919876543210'), 32);
        $whatsappNumber = preg_replace('/[\s()-]+/', '', $rawWhatsapp);
        $rawTelegram = inputText($body, 'telegram_handle', (string) ($current['telegram_handle'] ?? 'tambola_win'), 160);
        $next = [
            'whatsapp_enabled' => (bool) ($body['whatsapp_enabled'] ?? $current['whatsapp_enabled']),
            'whatsapp_number' => $whatsappNumber,
            'telegram_enabled' => (bool) ($body['telegram_enabled'] ?? $current['telegram_enabled']),
            'telegram_handle' => telegramHandle($rawTelegram),
            'mega_jackpot_text' => inputText($body, 'mega_jackpot_text', (string) ($current['mega_jackpot_text'] ?? 'Live Tambola contests'), 160),
        ];
        if (strlen($next['whatsapp_number']) > 24 || ($next['whatsapp_enabled'] && !preg_match('/^\+?\d{7,15}$/D', $next['whatsapp_number']))) {
            fail(400, 'Enter a valid WhatsApp number (7 to 15 digits with country code).');
        }
        if ($next['telegram_enabled'] && !preg_match('/^[A-Za-z0-9_]{4,32}$/D', $next['telegram_handle'])) {
            fail(400, 'Enter a valid Telegram username or t.me link.');
        }
        putSetting('support_widgets', $next + ['saved_by_admin' => true]);
        return $next;
    });
}

function supportTickets(?int $userId = null): array
{
    $result = $userId !== null
        ? rows('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC', [$userId])
        : rows("SELECT s.*, u.full_name, u.email FROM support_tickets s JOIN users u ON s.user_id = u.id
                ORDER BY FIELD(s.status, 'OPEN', 'IN_PROGRESS', 'RESOLVED'), s.id DESC");
    return array_map(dates(...), $result);
}

function openSupportTicket(int $userId, array $body): array
{
    $category = inputText($body, 'category', 'General', 100);
    $priority = strtoupper(inputText($body, 'priority', 'MEDIUM', 15));
    $message = inputText($body, 'message', '', 4000);
    $reference = inputText($body, 'ref_code', '', 100);
    if (!in_array($priority, ['LOW', 'MEDIUM', 'HIGH', 'URGENT'], true) || strlen($message) < 8) fail(400, 'Enter a valid priority and a message of at least 8 characters.');
    $id = insert('INSERT INTO support_tickets (ticket_number, user_id, category, priority, ref_code, message) VALUES (?, ?, ?, ?, ?, ?)',
        ['SUP-' . strtoupper(bin2hex(random_bytes(5))), $userId, $category, $priority, $reference ?: null, $message]);
    return dates(row('SELECT * FROM support_tickets WHERE id = ?', [$id]));
}

function updateSupportTicket(int $id, array $body): array
{
    $status = strtoupper(inputText($body, 'status', 'IN_PROGRESS', 20));
    $reply = inputText($body, 'admin_reply', '', 4000);
    if (!in_array($status, ['OPEN', 'IN_PROGRESS', 'RESOLVED'], true)) fail(400, 'Invalid ticket status.');
    sql("UPDATE support_tickets SET status = ?, admin_reply = COALESCE(NULLIF(?, ''), admin_reply) WHERE id = ?", [$status, $reply, $id]);
    $ticket = row('SELECT * FROM support_tickets WHERE id = ?', [$id]);
    if (!$ticket) fail(404, 'Support ticket not found.');
    return dates($ticket);
}
