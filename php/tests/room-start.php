<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/../tambola-private/app.php';

// Temporary copies shadow the installed tables for this connection only.
foreach (['users', 'contest_rooms', 'tickets', 'prize_claims', 'wallet_transactions'] as $table) {
    db()->exec("CREATE TEMPORARY TABLE `test_$table` LIKE `$table`");
    db()->exec("CREATE TEMPORARY TABLE `$table` LIKE `test_$table`");
}

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

function scheduledDraw(int $id): array
{
    sql('UPDATE contest_rooms SET starts_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?', [$id]);
    tickDraws($id);
    tickDraws($id);
    return row('SELECT * FROM contest_rooms WHERE id = ?', [$id]);
}

$player = insert("INSERT INTO users (full_name, email, mobile, referral_code, deposit_balance, winning_balance)
                  VALUES ('Tester', 'tester@example.test', '1234567890', 'TEST', 15, 500)");
$settings = ['title' => 'Test draw', 'max_tickets' => 10, 'ticket_price' => 10, 'auto_draw' => false];
$timer = createRoom(['starts_in_seconds' => 420 * 3600, 'draw_interval_sec' => 420] + $settings);
check(abs(roomTime($timer['starts_at']) - roomTime($timer['created_at']) - 420 * 3600) < 0.01, '420-hour start delay failed.');
check((int) $timer['draw_interval_sec'] === 420, 'Draw interval should be independent of start delay.');
check(amendRoom($timer['id'], ['max_tickets' => 20])['starts_at'] === $timer['starts_at'], 'Capacity change moved start time.');
foreach ([
    [['starts_in_mins' => 420], 25_200],
    [['starts_in_seconds' => 3_600_000_001], 3_600_000_001],
    [['starts_in_seconds' => 421], 421],
] as [$changes, $seconds]) {
    $before = microtime(true);
    $updated = amendRoom($timer['id'], $changes);
    $scheduled = roomTime($updated['starts_at']) - $seconds;
    check($scheduled >= $before - 0.01 && $scheduled <= microtime(true) + 0.01, 'Reschedule delay mismatch.');
}
foreach ([0, -1, 1.5, 1000000000000] as $invalid) {
    try {
        amendRoom($timer['id'], ['starts_in_seconds' => $invalid]);
        throw new RuntimeException('Invalid delay accepted.');
    } catch (ApiError $error) {
        check($error->status === 400, 'Invalid delay must return 400.');
    }
}

$low = createRoom(['tier' => 'GOLD'] + $settings)['id'];
buyTickets($low, $player, ['quantity' => 2]);
buyTickets($low, $player, ['quantity' => 2]);
tickDraws($low);
check(salesOpen(lockedRoom($low)), 'Sales should stay open until the deadline.');
$cancelled = scheduledDraw($low);
check($cancelled['status'] === 'CANCELLED' && paise($cancelled['refunded_amount']) === 4000, 'Expected a full refund.');
check(paise($cancelled['merchant_commission']) === 0 && paise($cancelled['prize_pool']) === 0, 'Commission and prizes must be reversed.');
check(walletBalances(walletUser($player)) === ['deposit_balance' => 15.0, 'winning_balance' => 500.0], 'Wallet split was not restored.');
check(count(rows("SELECT id FROM wallet_transactions WHERE txn_type = 'TICKET_REFUND'")) === 2, 'Refund each purchase once.');

$odd = createRoom(['tier' => 'STARTER', 'max_tickets' => 11] + $settings);
check($odd['min_tickets_to_start'] === 6, 'Odd capacities must round up.');
buyTickets($odd['id'], $player, ['quantity' => 5]);
try {
    roomAction($odd['id'], 'START');
    throw new RuntimeException('Manual start below half succeeded.');
} catch (ApiError $error) {
    check($error->status === 409 && str_contains($error->getMessage(), '50%'), 'Expected a minimum sales error.');
}
buyTickets($odd['id'], $player, ['quantity' => 1]);
check(roomAction($odd['id'], 'START')['status'] === 'LIVE', 'Manual start should now succeed.');

$half = createRoom(['tier' => 'DIAMOND'] + $settings)['id'];
buyTickets($half, $player, ['quantity' => 5]);
check(scheduledDraw($half)['status'] === 'LIVE', 'Exactly half must start.');
$empty = createRoom(['tier' => 'MEGA_JACKPOT'] + $settings)['id'];
check(scheduledDraw($empty)['status'] === 'CANCELLED', 'Empty room must cancel.');

$legacy = createRoom($settings)['id'];
buyTickets($legacy, $player, ['quantity' => 1]);
sql('UPDATE wallet_transactions SET room_id = NULL, deposit_amount = NULL, winning_amount = NULL WHERE room_id = ?', [$legacy]);
sql('UPDATE contest_rooms SET dynamic_prizes = 0, total_collection = 0 WHERE id = ?', [$legacy]);
$before = walletBalances(walletUser($player));
check(scheduledDraw($legacy)['status'] === 'CANCELLED', 'Legacy room must cancel.');
$before['deposit_balance'] += 10;
check(walletBalances(walletUser($player)) === $before, 'Missing split should refund the full payment to deposits.');

echo "Room start and refund checks passed.\n";
