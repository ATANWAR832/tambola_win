<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/../tambola-private/app.php';
require_once __DIR__ . '/../tambola-private/routes.php';

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

foreach (['/api/admin/contest-finance', '/api/admin/room-transactions'] as $path) {
    foreach (['POST', 'PATCH', 'PUT', 'DELETE'] as $method) {
        try {
            routeAdmin($method, $path, ['amount' => 1]);
        } catch (ApiError $error) {
            check($error->status === 405, 'Report endpoints must reject writes.');
        }
    }
}

$from = '2024-02-28T18:30:00.000Z';
$to = '2024-02-29T18:30:00.000Z';
foreach ([['from' => $from], ['from' => $to, 'to' => $from], ['from' => '2023-02-29T00:00:00.000Z', 'to' => $to]] as $invalid) {
    try {
        financePeriod($invalid);
        throw new RuntimeException('Invalid period accepted.');
    } catch (ApiError $error) {
        check($error->status === 400, 'Invalid periods should produce HTTP 400.');
    }
}

// Shadow the installed tables only for this connection.
foreach (['users', 'contest_rooms', 'prize_claims', 'wallet_transactions'] as $table) {
    db()->exec("CREATE TEMPORARY TABLE `test_$table` LIKE `$table`");
    db()->exec("CREATE TEMPORARY TABLE `$table` LIKE `test_$table`");
}
$period = financePeriod(compact('from', 'to'));
$player = insert("INSERT INTO users (full_name, email, mobile, referral_code)
                  VALUES ('Tester', 'tester@example.test', '1234567890', 'TEST')");
$settings = ['title' => 'Test draw', 'tier' => 'STARTER'];
$included = createRoom($settings)['id'];
$excluded = createRoom($settings)['id'];
sql('UPDATE contest_rooms SET starts_at = ? WHERE id = ?', [$period[0], $included]);
sql('UPDATE contest_rooms SET starts_at = ? WHERE id = ?', [$period[1], $excluded]);
check(count(contestFinanceRooms([])) === 2, 'All time should include both rooms.');
$report = contestFinanceRooms($period);
check(array_column($report, 'id') === [$included] && $report[0]['starts_at'] === $from, 'Room boundary mismatch.');
check($report[0]['status'] === 'UPCOMING', 'Opening a report must not advance the draw.');

foreach (['2024-02-28 18:29:59.999', ...array_fill(0, 50, $period[0]), '2024-02-29 18:29:59.999', $period[1]] as $time) {
    sql("INSERT INTO wallet_transactions (user_id, room_id, txn_type, amount, status, created_at)
         VALUES (?, ?, 'TICKET_BUY', 10, 'COMPLETED', ?)", [$player, $excluded, $time]);
}
$first = roomTransactions(null, $period);
check(count($first['transactions']) === 50 && $first['transactions'][0]['created_at'] === '2024-02-29T18:29:59.999Z', 'Upper bound mismatch.');
$last = roomTransactions($first['next_before'], $period);
check(array_column($last['transactions'], 'created_at') === [$from] && $last['next_before'] === null, 'Lower bound or pagination mismatch.');
echo "Contest finance checks passed.\n";
