<?php
declare(strict_types=1);

const PATTERNS = [
    ['FULL_HOUSE', '1st Full House', 20], ['SECOND_FULL_HOUSE', '2nd Full House', 12],
    ['TOP_LINE', 'Top Line', 7], ['MIDDLE_LINE', 'Middle Line', 7], ['BOTTOM_LINE', 'Bottom Line', 7],
    ['FOUR_CORNERS', 'Four Corners', 6], ['EARLY_FIVE', 'Early Five', 5], ['LUCKY_STAR', 'Lucky Star', 6],
];
const ROOM_PRICES = ['STARTER' => 50, 'SILVER' => 100, 'GOLD' => 250, 'DIAMOND' => 500, 'MEGA_JACKPOT' => 1000];
const REFERRAL_COMMISSION_PERCENT = 5;

function referralCommissionPaise(int $costPaise): int
{
    return $costPaise > 0 ? intdiv($costPaise * REFERRAL_COMMISSION_PERCENT + 50, 100) : 0;
}

function finance(int $price, int $count): array
{
    $collection = $price * $count;
    $commission = intdiv(30 * $collection + 50, 100);
    $pool = $collection - $commission;
    $prizes = $fractions = [];
    $remainder = $pool;
    foreach (PATTERNS as $i => [$key, $label, $percent]) {
        $numerator = $collection * $percent;
        $payout = intdiv($numerator, 100);
        $prizes[$i] = ['key' => $key, 'label' => $label, 'percentage' => $percent, 'max_winners' => 1, 'payout_per_winner' => $payout];
        $fractions[$i] = $numerator % 100;
        $remainder -= $payout;
    }
    arsort($fractions, SORT_NUMERIC);
    foreach (array_slice(array_keys($fractions), 0, $remainder) as $i) $prizes[$i]['payout_per_winner']++;
    foreach ($prizes as &$prize) $prize['payout_per_winner'] /= 100;
    unset($prize);
    return [$collection, $commission, $pool, $prizes];
}

function secureShuffle(array $values): array
{
    for ($i = count($values) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$values[$i], $values[$j]] = [$values[$j], $values[$i]];
    }
    return $values;
}

function ticketGrid(): array
{
    $counts = array_fill(0, 9, 1);
    for ($i = 0; $i < 6; $i++) {
        $eligible = array_keys(array_filter($counts, static fn (int $count) => $count < 3));
        $counts[$eligible[random_int(0, count($eligible) - 1)]]++;
    }
    arsort($counts, SORT_NUMERIC);
    $rowCounts = [0, 0, 0];
    $grid = array_fill(0, 3, array_fill(0, 9, null));
    foreach ($counts as $column => $count) {
        $available = secureShuffle([0, 1, 2]);
        usort($available, static fn (int $a, int $b) => $rowCounts[$a] <=> $rowCounts[$b]);
        $selected = array_slice($available, 0, $count);
        sort($selected);
        $start = $column === 0 ? 1 : $column * 10;
        $end = $column === 8 ? 90 : $column * 10 + 9;
        $numbers = array_slice(secureShuffle(range($start, $end)), 0, $count);
        sort($numbers);
        foreach ($selected as $i => $r) {
            $grid[$r][$column] = $numbers[$i];
            $rowCounts[$r]++;
        }
    }
    return $grid;
}

function validatesPattern(array $grid, array $called, string $key): bool
{
    [$top, $middle, $bottom] = array_map(static fn (array $line) => array_values(array_filter($line, 'is_int')), $grid);
    if (count($top) !== 5 || count($middle) !== 5 || count($bottom) !== 5) return false;
    $full = array_merge($top, $middle, $bottom);
    $corners = [$top[0], $top[4], $bottom[0], $bottom[4]];
    if ($key === 'EARLY_FIVE') return count(array_intersect($full, $called)) >= 5;
    $required = match ($key) {
        'TOP_LINE' => $top, 'MIDDLE_LINE' => $middle, 'BOTTOM_LINE' => $bottom,
        'FOUR_CORNERS' => $corners, 'LUCKY_STAR' => [...$corners, $middle[2]],
        'FULL_HOUSE', 'SECOND_FULL_HOUSE' => $full,
        default => [],
    };
    return $required !== [] && array_diff($required, $called) === [];
}

function terminalRoom(array $room): bool
{
    return in_array($room['status'], ['COMPLETED', 'CANCELLED'], true);
}

function roomTime(string $date): float
{
    return (float) (new DateTimeImmutable($date))->format('U.u');
}

function salesOpen(array $room): bool
{
    return $room['status'] === 'UPCOMING' && (bool) $room['dynamic_prizes'] && roomTime($room['starts_at']) > microtime(true);
}

function minimumTicketsToStart(int $capacity): int
{
    return intdiv($capacity + 1, 2);
}

function roomView(array $room, array $claims = []): array
{
    $counts = [];
    $paid = 0;
    foreach ($claims as $claim) {
        $key = $claim['prize_key'];
        $counts[$key] = ($counts[$key] ?? 0) + 1;
        $paid += paise($claim['payout_amount']);
    }
    $room['sales_open'] = salesOpen($room);
    $room['min_tickets_to_start'] = minimumTicketsToStart((int) $room['max_tickets']);
    $pool = paise($room['prize_pool']);
    $room['prizes_paid'] = $paid / 100;
    $room['pending_prizes'] = terminalRoom($room) ? 0 : max(0, $pool - $paid) / 100;
    $room['unclaimed_prizes'] = $room['status'] === 'COMPLETED' ? max(0, $pool - $paid) / 100 : 0;
    $room['claims_count'] = count($claims);
    foreach (['auto_draw', 'auto_created', 'dynamic_prizes', 'single_prize_per_player'] as $field) $room[$field] = (bool) $room[$field];
    foreach (['ticket_price', 'prize_pool', 'refunded_amount'] as $field) $room[$field] = (float) $room[$field];
    foreach (['total_collection', 'merchant_commission'] as $field) $room[$field] = $room['dynamic_prizes'] ? (float) $room[$field] : null;
    $room['called_numbers'] = decoded($room['called_numbers']);
    $room['prizes_config'] = array_map(static fn (array $item) => $item + ['claimed_count' => $counts[$item['key']] ?? 0], decoded($room['prizes_config']));
    return dates($room, ['starts_at', 'created_at', 'finalized_at', 'claims_close_at', 'last_called_at']);
}

function lockedRoom(int $id): array
{
    $room = row('SELECT * FROM contest_rooms WHERE id = ? FOR UPDATE', [$id]);
    if (!$room) fail(404, 'Contest room not found.');
    return $room;
}

function roomWithHistory(int $id, int $userId): array
{
    return atomic(function () use ($id, $userId): array {
        $room = row('SELECT * FROM contest_rooms WHERE id = ?', [$id]);
        if (!$room) fail(404, 'Contest room not found.');
        $tickets = rows('SELECT id, ticket_code, grid, daubed_numbers, created_at FROM tickets WHERE room_id = ? AND user_id = ? ORDER BY id', [$id, $userId]);
        $claims = rows('SELECT c.id, c.prize_key, c.prize_label, c.payout_amount, c.ticket_id, c.claimed_at,
            u.full_name AS winner_name, t.ticket_code, c.user_id = ? AS is_mine FROM prize_claims c
            JOIN users u ON u.id = c.user_id JOIN tickets t ON t.id = c.ticket_id
            WHERE c.room_id = ? ORDER BY c.id DESC', [$userId, $id]);
        $room['my_tickets_count'] = count($tickets);
        return ['room' => roomView($room, $claims), 'tickets' => array_map(ticketView(...), $tickets), 'claims' => array_map(claimView(...), $claims)];
    });
}

function ticketView(array $ticket): array
{
    $ticket['grid'] = decoded($ticket['grid']);
    $ticket['daubed_numbers'] = decoded($ticket['daubed_numbers']);
    return dates($ticket);
}

function claimView(array $claim): array
{
    $claim['payout_amount'] = (float) $claim['payout_amount'];
    $claim['is_mine'] = (bool) ($claim['is_mine'] ?? false);
    return dates($claim, ['claimed_at']);
}

function listRooms(int $userId = 0, bool $admin = false): array
{
    return atomic(function () use ($userId, $admin): array {
        $order = $admin ? 'r.id DESC' : "FIELD(r.status, 'LIVE', 'UPCOMING', 'PAUSED', 'COMPLETED', 'CANCELLED'), r.starts_at";
        $rooms = rows("SELECT r.*, (SELECT COUNT(*) FROM tickets t WHERE t.room_id = r.id AND t.user_id = ?) AS my_tickets_count
                      FROM contest_rooms r ORDER BY $order", [$userId]);
        $claims = [];
        foreach (rows('SELECT room_id, prize_key, payout_amount FROM prize_claims') as $claim) $claims[$claim['room_id']][] = $claim;
        return array_map(static fn (array $room) => roomView($room, $claims[$room['id']] ?? []), $rooms);
    });
}

function buyTickets(int $id, int $userId, array $body): array
{
    $quantity = integer($body['quantity'] ?? 1, 1, 100);
    if ($quantity !== 1) fail(400, 'Only 1 ticket per player is allowed in a contest room.');
    $request = inputText($body, 'request_id', '', 36) ?: null;
    if ($request !== null && !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/Di', $request)) fail(400, 'Invalid purchase request.');
    return atomic(function () use ($id, $userId, $quantity, $request): array {
        $room = lockedRoom($id);
        $user = walletUser($userId, true);
        $existing = $request ? row('SELECT id, user_id, room_id FROM wallet_transactions WHERE purchase_request_id = ?', [$request]) : null;
        if ($existing) {
            if ((int) $existing['user_id'] !== $userId || (int) $existing['room_id'] !== $id) fail(409, 'Purchase request was already used.');
            $tickets = rows('SELECT id, ticket_code, grid, daubed_numbers, created_at FROM tickets WHERE purchase_transaction_id = ?', [$existing['id']]);
            if (count($tickets) !== $quantity) fail(409, 'Purchase request was already used.');
            return [['tickets' => array_map(ticketView(...), $tickets), 'room' => roomView($room), 'balances' => walletBalances($user), 'replayed' => true], 200];
        }
        if (!salesOpen($room)) fail(409, 'Ticket sales are closed for this room.');
        $sold = (int) $room['tickets_sold'] + $quantity;
        if ($sold > (int) $room['max_tickets']) fail(409, 'There are fewer tickets available than requested.');
        $owned = (int) row('SELECT COUNT(*) AS count FROM tickets WHERE user_id = ? AND room_id = ?', [$userId, $id])['count'];
        if ($owned + $quantity > 1) fail(409, 'You have already purchased your 1 allowed ticket for this contest room.');
        $price = paise($room['ticket_price']);
        $cost = $price * $quantity;
        $deposit = min(paise($user['deposit_balance']), $cost);
        $winning = $cost - $deposit;
        if (paise($user['winning_balance']) < $winning) fail(400, 'Insufficient wallet balance.');
        [$collection, $commission, $pool, $prizes] = finance($price, $sold);
        $delta = $commission - paise($room['merchant_commission']);
        $purchase = insert("INSERT INTO wallet_transactions (user_id, room_id, txn_type, amount, reference_code, status,
            deposit_amount, winning_amount, merchant_commission, purchase_request_id) VALUES (?, ?, 'TICKET_BUY', ?, ?, 'COMPLETED', ?, ?, ?, ?)",
            [$userId, $id, money($cost), $room['room_code'], money($deposit), money($winning), money($delta), $request]);
        sql('UPDATE users SET deposit_balance = deposit_balance - ?, winning_balance = winning_balance - ? WHERE id = ?',
            [money($deposit), money($winning), $userId]);
        $tickets = [];
        for ($i = 0; $i < $quantity; $i++) {
            $ticket = insert("INSERT INTO tickets (room_id, user_id, ticket_code, grid, daubed_numbers, purchase_transaction_id)
                VALUES (?, ?, ?, ?, '[]', ?)", [$id, $userId, $room['room_code'] . '-' . strtoupper(bin2hex(random_bytes(6))), json(ticketGrid()), $purchase]);
            $tickets[] = ticketView(row('SELECT id, ticket_code, grid, daubed_numbers, created_at FROM tickets WHERE id = ?', [$ticket]));
        }
        sql('UPDATE contest_rooms SET tickets_sold = ?, total_collection = ?, merchant_commission = ?, prize_pool = ?, prizes_config = ? WHERE id = ?',
            [$sold, money($collection), money($commission), money($pool), json($prizes), $id]);
        $referrerId = isset($user['referred_by_user_id']) ? (int) $user['referred_by_user_id'] : 0;
        $referralCommission = $referrerId > 0 && $referrerId !== $userId ? referralCommissionPaise($cost) : 0;
        if ($referralCommission > 0) {
            $referrer = row('SELECT id, status FROM users WHERE id = ? FOR UPDATE', [$referrerId]);
            if ($referrer && $referrer['status'] === 'ACTIVE') {
                sql('UPDATE users SET deposit_balance = deposit_balance + ? WHERE id = ?',
                    [money($referralCommission), $referrerId]);
                $note = sprintf('5%% ticket commission from %s (%d ticket%s in %s)',
                    $user['full_name'], $quantity, $quantity === 1 ? '' : 's', $room['room_code']);
                sql("INSERT INTO wallet_transactions (user_id, room_id, txn_type, rail, amount, reference_code, status, admin_note)
                     VALUES (?, ?, 'REFERRAL_BONUS', 'INTERNAL', ?, ?, 'COMPLETED', ?)",
                    [$referrerId, $id, money($referralCommission), $user['referral_code'], $note]);
            }
        }
        return [['tickets' => $tickets, 'room' => roomView(lockedRoom($id)), 'balances' => walletBalances(walletUser($userId))], 201];
    });
}

function daubTicket(int $id, int $ticketId, int $userId, array $body): array
{
    $number = integer($body['number'] ?? null, 1, 90);
    return atomic(function () use ($id, $ticketId, $userId, $number): array {
        $room = row('SELECT status, called_numbers FROM contest_rooms WHERE id = ?', [$id]);
        $ticket = row('SELECT grid, daubed_numbers FROM tickets WHERE id = ? AND room_id = ? AND user_id = ? FOR UPDATE', [$ticketId, $id, $userId]);
        if (!$room || !$ticket) fail(404, 'Ticket or room not found.');
        if ($room['status'] === 'CANCELLED') fail(409, 'This room was cancelled.');
        $numbers = array_merge(...decoded($ticket['grid']));
        if (!in_array($number, decoded($room['called_numbers']), true) || !in_array($number, $numbers, true)) fail(400, 'The number must be called and on your ticket.');
        $daubed = decoded($ticket['daubed_numbers']);
        $key = array_search($number, $daubed, true);
        if ($key === false) $daubed[] = $number;
        else { unset($daubed[$key]); $daubed = array_values($daubed); }
        sql('UPDATE tickets SET daubed_numbers = ? WHERE id = ?', [json($daubed), $ticketId]);
        return ['ticketId' => $ticketId, 'daubed_numbers' => $daubed];
    });
}

function claimPrize(int $id, int $userId, array $body): array
{
    $ticketId = integer($body['ticket_id'] ?? null);
    $key = strtoupper(inputText($body, 'prize_key', '', 40));
    return atomic(function () use ($id, $userId, $ticketId, $key): array {
        $room = lockedRoom($id);
        if ($room['status'] === 'UPCOMING') fail(400, 'Game has not started yet.');
        if (terminalRoom($room) || ($room['claims_close_at'] && roomTime($room['claims_close_at']) <= microtime(true))) {
            fail(409, 'Prize claims are closed for this room.');
        }
        $ticket = row('SELECT * FROM tickets WHERE id = ? AND room_id = ? AND user_id = ?', [$ticketId, $id, $userId]);
        if (!$ticket) fail(404, 'Ticket not found for your account in this room.');
        $prizes = array_column(decoded($room['prizes_config']), null, 'key');
        $prize = $prizes[$key] ?? null;
        if (!$prize || $prize['payout_per_winner'] <= 0) fail(409, 'This pattern has no available prize.');
        $counts = [];
        foreach (rows('SELECT prize_key, user_id FROM prize_claims WHERE room_id = ?', [$id]) as $claim) {
            if (((bool) $room['single_prize_per_player'] || (bool) $room['dynamic_prizes']) && (int) $claim['user_id'] === $userId) {
                fail(409, 'You already won a prize in this room.');
            }
            $counts[$claim['prize_key']] = ($counts[$claim['prize_key']] ?? 0) + 1;
        }
        if ($key === 'SECOND_FULL_HOUSE' && empty($counts['FULL_HOUSE'])) fail(409, 'The 1st Full House must be claimed first.');
        $slots = (bool) $room['dynamic_prizes'] ? 1 : (int) $prize['max_winners'];
        if (($counts[$key] ?? 0) >= $slots) fail(409, 'This pattern has already been claimed.');
        if (!validatesPattern(decoded($ticket['grid']), decoded($room['called_numbers']), $key)) fail(400, 'The required numbers have not all been called.');
        $user = walletUser($userId, true);
        $cash = money(paise($prize['payout_per_winner']));
        $claimId = insert('INSERT INTO prize_claims (room_id, ticket_id, user_id, prize_key, prize_label, payout_amount, exclusive_prize)
            VALUES (?, ?, ?, ?, ?, ?, ?)', [$id, $ticketId, $userId, $key, $prize['label'], $cash, $room['dynamic_prizes']]);
        sql('UPDATE users SET winning_balance = winning_balance + ? WHERE id = ?', [$cash, $userId]);
        sql("INSERT INTO wallet_transactions (user_id, room_id, txn_type, amount, reference_code, status, prize_claim_id)
            VALUES (?, ?, 'PRIZE_WIN', ?, ?, 'COMPLETED', ?)", [$userId, $id, $cash, $room['room_code'] . ':' . $key, $claimId]);
        $counts[$key] = ($counts[$key] ?? 0) + 1;
        $pending = array_filter($prizes, static fn (array $p) => $p['payout_per_winner'] > 0 && ($counts[$p['key']] ?? 0) < $p['max_winners']);
        if (!$pending) sql("UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = ?", [$id]);
        $claim = claimView(row('SELECT id, prize_key, prize_label, payout_amount, ticket_id, claimed_at FROM prize_claims WHERE id = ?', [$claimId]) +
            ['is_mine' => true, 'winner_name' => $user['full_name'], 'ticket_code' => $ticket['ticket_code']]);
        return ['claim' => $claim, 'balances' => walletBalances(walletUser($userId)), 'room_status' => !$pending ? 'COMPLETED' : $room['status']];
    });
}
