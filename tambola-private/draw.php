<?php
declare(strict_types=1);

function startDelaySeconds(array $body): ?int
{
    // Keep starts_at within the DATETIME range, including for older clients sending minutes.
    $maxSeconds = strtotime('9999-12-31 23:59:59') - time();
    if (array_key_exists('starts_in_seconds', $body)) {
        return integer($body['starts_in_seconds'], 1, $maxSeconds);
    }
    if (array_key_exists('starts_in_mins', $body)) {
        return integer($body['starts_in_mins'], 1, intdiv($maxSeconds, 60)) * 60;
    }
    return null;
}

function createRoom(array $body, bool $automatic = false): array
{
    $title = inputText($body, 'title', '', 160);
    $tier = strtoupper(inputText($body, 'tier', 'SILVER', 20));
    if (strlen($title) < 3 || !isset(ROOM_PRICES[$tier])) fail(400, 'Enter a room title and supported tier.');
    $price = amount($body['ticket_price'] ?? ROOM_PRICES[$tier], 1, 99_999_999_999);
    $capacity = integer($body['max_tickets'] ?? 600, 10, 600);
    $delay = startDelaySeconds($body) ?? 300;
    $interval = integer($body['draw_interval_sec'] ?? 6, 2);
    $autoDraw = ($body['auto_draw'] ?? true) === true;
    $prizes = finance($price, 0)[3];
    $id = insert("INSERT INTO contest_rooms (room_code, title, tier, ticket_price, max_tickets, starts_at, draw_interval_sec,
        auto_draw, auto_created, called_numbers, prizes_config) VALUES (?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND), ?, ?, ?, '[]', ?)",
        ['TWP-' . strtoupper(bin2hex(random_bytes(6))), $title, $tier, money($price), $capacity, $delay, $interval, (int) $autoDraw, (int) $automatic, json($prizes)]);
    return roomView(row('SELECT * FROM contest_rooms WHERE id = ?', [$id]));
}

function roomAutomation(?bool $change = null): array
{
    $key = 'contest_room_automation';
    $defaults = ['title' => 'Silver Arena', 'tier' => 'SILVER', 'ticket_price' => 100, 'max_tickets' => 600, 'starts_in_mins' => 5, 'draw_interval_sec' => 6, 'auto_draw' => true];
    $known = setting($key);
    if ($change === null && !($known['enabled'] ?? false)) return ['automation' => ['enabled' => false] + $defaults, 'room' => null];
    return atomic(function () use ($key, $change, $defaults): array {
        $current = lockSetting($key);
        $enabled = $change ?? ($current['enabled'] ?? false);
        if ($change !== null) putSetting($key, ['enabled' => $enabled]);
        $next = null;
        if ($enabled && !row("SELECT id FROM contest_rooms WHERE auto_created = 1 AND status IN ('UPCOMING', 'LIVE', 'PAUSED') LIMIT 1")) {
            $next = createRoom($defaults, true);
        }
        return ['automation' => ['enabled' => $enabled] + $defaults, 'room' => $next];
    });
}

function automationDetails(): array
{
    return ['enabled' => (bool) (setting('contest_room_automation')['enabled'] ?? false), 'starts_in_mins' => 5,
        'title' => 'Silver Arena', 'tier' => 'SILVER', 'ticket_price' => 100, 'max_tickets' => 600, 'draw_interval_sec' => 6, 'auto_draw' => true];
}

function drawBall(array $room): array
{
    $balls = decoded($room['called_numbers']);
    $remaining = array_values(array_diff(range(1, 90), $balls));
    if (!$remaining) fail(409, 'All 90 balls have been called.');
    $ball = $remaining[random_int(0, count($remaining) - 1)];
    $balls[] = $ball;
    $last = count($balls) >= 90;
    $status = $last && !$room['dynamic_prizes'] ? 'COMPLETED' : $room['status'];
    sql('UPDATE contest_rooms SET called_numbers = ?, current_ball = ?, last_called_at = UTC_TIMESTAMP(3), status = ?,
         claims_close_at = IF(?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 60 SECOND), claims_close_at) WHERE id = ?',
        [json($balls), $ball, $status, (int) ($last && $room['dynamic_prizes']), $room['id']]);
    return lockedRoom((int) $room['id']);
}

function tickDraws(?int $onlyRoom = null): void
{
    $params = $onlyRoom === null ? [] : [$onlyRoom];
    $due = rows("SELECT id FROM contest_rooms WHERE (
            (status = 'UPCOMING' AND starts_at <= UTC_TIMESTAMP(3))
            OR (status IN ('LIVE', 'PAUSED') AND claims_close_at <= UTC_TIMESTAMP(3))
            OR (status = 'LIVE' AND auto_draw = 1 AND claims_close_at IS NULL
                AND (last_called_at IS NULL OR TIMESTAMPDIFF(MICROSECOND, last_called_at, UTC_TIMESTAMP(3)) >= draw_interval_sec * 1000000))
        )" . ($onlyRoom === null ? '' : ' AND id = ?') . ' ORDER BY id', $params);
    foreach ($due as $candidate) {
        $advance = static function () use ($candidate): void {
            $id = (int) $candidate['id'];
            $room = row('SELECT * FROM contest_rooms WHERE id = ? FOR UPDATE', [$id]);
            if (!$room || terminalRoom($room)) return;
            $now = microtime(true);
            if ($room['status'] === 'UPCOMING' && roomTime($room['starts_at']) <= $now) {
                if ($room['tickets_sold'] < minimumTicketsToStart((int) $room['max_tickets'])) {
                    cancelAndRefund($room);
                    return;
                }
                sql("UPDATE contest_rooms SET status = 'LIVE', finalized_at = IF(dynamic_prizes, UTC_TIMESTAMP(3), NULL),
                     last_called_at = UTC_TIMESTAMP(3) WHERE id = ?", [$id]);
            } elseif ($room['claims_close_at'] && roomTime($room['claims_close_at']) <= $now) {
                sql("UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = ?", [$id]);
            } elseif ($room['status'] === 'LIVE' && $room['auto_draw'] && !$room['claims_close_at']
                && (!$room['last_called_at'] || roomTime($room['last_called_at']) + $room['draw_interval_sec'] <= $now)) {
                if (count(decoded($room['called_numbers'])) >= 90) {
                    sql("UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = ?", [$id]);
                } else {
                    drawBall($room);
                }
            }
        };
        try {
            atomic($advance);
        } catch (ApiError $error) {
            // A disputed purchase in one room must not stop other draws or the lobby.
            if ($error->status !== 409) throw $error;
            error_log("Draw check failed for room {$candidate['id']}: " . $error->getMessage());
        }
    }
    if ($onlyRoom === null) roomAutomation();
}

function amendRoom(int $id, array $body): array
{
    return atomic(function () use ($id, $body): array {
        $room = lockedRoom($id);
        if (isset($body['title'])) {
            $name = inputText($body, 'title', '', 160);
            if (strlen($name) < 3) fail(400, 'Enter a title of at least three characters.');
            sql('UPDATE contest_rooms SET title = ? WHERE id = ?', [$name, $id]);
        }
        if (isset($body['max_tickets'])) {
            $capacity = integer($body['max_tickets'], 10, 600);
            if ($room['status'] === 'UPCOMING' && roomTime($room['starts_at']) <= microtime(true)) fail(409, 'The scheduled start time has passed.');
            if (terminalRoom($room) || $capacity < (int) $room['tickets_sold']) fail(409, 'Capacity must cover all tickets sold and the contest must be open.');
            sql('UPDATE contest_rooms SET max_tickets = ? WHERE id = ?', [$capacity, $id]);
        }
        $delay = startDelaySeconds($body);
        if ($delay !== null) {
            if (!salesOpen($room)) fail(409, 'Start time can only be changed before the contest begins.');
            sql('UPDATE contest_rooms SET starts_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND) WHERE id = ?', [$delay, $id]);
        }
        return roomView(lockedRoom($id));
    });
}

function cancelAndRefund(array $room): void
{
    $id = (int) $room['id'];
    if (row('SELECT id FROM prize_claims WHERE room_id = ? LIMIT 1', [$id])) fail(409, 'This draw has already paid prizes.');
    // Older purchases identify the room by code and may predate wallet splits.
    $debits = rows("SELECT * FROM wallet_transactions WHERE txn_type = 'TICKET_BUY' AND status = 'COMPLETED'
        AND (room_id = ? OR (room_id IS NULL AND reference_code = ?)) ORDER BY user_id, id",
        [$id, $room['dynamic_prizes'] ? null : $room['room_code']]);
    $price = paise($room['ticket_price']);
    $owed = [];
    foreach (rows('SELECT user_id, COUNT(*) AS quantity FROM tickets WHERE room_id = ? GROUP BY user_id', [$id]) as $owner) {
        $owed[$owner['user_id']] = $price * $owner['quantity'];
    }
    $total = 0;
    foreach ($debits as $debit) {
        $amount = paise($debit['amount']);
        $total += $amount;
        $owed[$debit['user_id']] = ($owed[$debit['user_id']] ?? 0) - $amount;
    }
    if (array_filter($owed) || $total !== $price * $room['tickets_sold'] || ($room['dynamic_prizes'] && $total !== paise($room['total_collection']))) {
        fail(409, 'Purchase records do not match the room tickets.');
    }
    foreach ($debits as $debit) {
        $debit['deposit_amount'] ??= $debit['amount'];
        $debit['winning_amount'] ??= 0;
        if ($debit['deposit_amount'] < 0 || $debit['winning_amount'] < 0
            || paise($debit['deposit_amount']) + paise($debit['winning_amount']) !== paise($debit['amount'])) {
            fail(409, 'Invalid wallet split for a ticket purchase.');
        }
        sql("INSERT INTO wallet_transactions (user_id, room_id, txn_type, amount, reference_code, status,
            deposit_amount, winning_amount, merchant_commission, refunded_transaction_id) VALUES (?, ?, 'TICKET_REFUND', ?, ?, 'COMPLETED', ?, ?, ?, ?)",
            [$debit['user_id'], $id, $debit['amount'], $debit['reference_code'], $debit['deposit_amount'], $debit['winning_amount'], $debit['merchant_commission'], $debit['id']]);
        sql('UPDATE users SET deposit_balance = deposit_balance + ?, winning_balance = winning_balance + ? WHERE id = ?',
            [$debit['deposit_amount'], $debit['winning_amount'], $debit['user_id']]);
    }
    $prizes = finance(0, 0)[3];
    sql("UPDATE contest_rooms SET status = 'CANCELLED', refunded_amount = ?, merchant_commission = 0,
        prize_pool = 0, prizes_config = ?, finalized_at = COALESCE(finalized_at, UTC_TIMESTAMP(3)), claims_close_at = NULL WHERE id = ?",
        [money($total), json($prizes), $id]);
}

function roomAction(int $id, string $action): array
{
    return atomic(function () use ($id, $action): array {
        $room = lockedRoom($id);
        if (($action === 'CANCEL' && $room['status'] === 'CANCELLED') || ($action === 'COMPLETE' && $room['status'] === 'COMPLETED')) return roomView($room);
        if (terminalRoom($room)) fail(409, 'This contest is already closed.');
        switch ($action) {
            case 'START':
                if ($room['status'] !== 'UPCOMING') fail(409, 'Only an upcoming contest can be started.');
                $minimum = minimumTicketsToStart((int) $room['max_tickets']);
                if ($room['tickets_sold'] < $minimum) fail(409, "Sell at least $minimum tickets (50% of capacity) before starting the draw.");
                sql("UPDATE contest_rooms SET status = 'LIVE', finalized_at = COALESCE(finalized_at, UTC_TIMESTAMP(3)), last_called_at = UTC_TIMESTAMP(3) WHERE id = ?", [$id]);
                break;
            case 'PAUSE':
                if ($room['status'] !== 'LIVE' || $room['claims_close_at']) fail(409, 'Only an active draw can be paused.');
                sql("UPDATE contest_rooms SET status = 'PAUSED' WHERE id = ?", [$id]);
                break;
            case 'RESUME':
                if ($room['status'] !== 'PAUSED') fail(409, 'Only a paused room can be resumed.');
                sql("UPDATE contest_rooms SET status = 'LIVE', last_called_at = UTC_TIMESTAMP(3) WHERE id = ?", [$id]);
                break;
            case 'CALL_NEXT':
                if ($room['status'] !== 'LIVE' || $room['claims_close_at']) fail(409, 'Only a live draw can call the next number.');
                return roomView(drawBall($room));
            case 'COMPLETE':
                if ($room['status'] === 'UPCOMING') fail(409, 'The draw has not started yet.');
                if ($room['dynamic_prizes'] && (!$room['claims_close_at'] || roomTime($room['claims_close_at']) > microtime(true))) {
                    fail(409, 'Wait until the final claim window closes.');
                }
                sql("UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = ?", [$id]);
                break;
            case 'CANCEL':
                cancelAndRefund($room);
                break;
            case 'RESET':
                fail(409, 'Create a new room to run another draw.');
            default:
                fail(400, 'Unsupported room action.');
        }
        return roomView(lockedRoom($id));
    });
}

function deleteRoom(int $id): void
{
    atomic(function () use ($id): void {
        $room = lockedRoom($id);
        if ($room['tickets_sold'] || row('SELECT id FROM tickets WHERE room_id = ? LIMIT 1', [$id])
            || row('SELECT id FROM wallet_transactions WHERE room_id = ? LIMIT 1', [$id])) {
            fail(409, 'Rooms with tickets or transactions must be kept for the audit history.');
        }
        sql('DELETE FROM contest_rooms WHERE id = ?', [$id]);
    });
}
