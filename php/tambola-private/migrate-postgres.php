<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/app.php';

const MIGRATION_TABLES = ['users', 'admin_users', 'contest_rooms', 'tickets', 'prize_claims',
    'payment_merchants', 'wallet_transactions', 'support_tickets', 'site_settings'];

function migrateTables(PDO $source): array
{
    $counts = [];
    $referrals = [];
    foreach (MIGRATION_TABLES as $table) {
        if (row("SELECT 1 FROM `$table` LIMIT 1")) fail(409, "Destination table $table must be empty.");
    }
    foreach (MIGRATION_TABLES as $table) {
        $order = $table === 'site_settings' ? '"key"' : 'id';
        $records = $source->query("SELECT * FROM public.\"$table\" ORDER BY $order");
        $columns = array_column(rows("SHOW FULL COLUMNS FROM `$table`"), null, 'Field');
        $columns = array_filter($columns, static fn (array $column) => stripos($column['Extra'], 'GENERATED') === false);
        $counts[$table] = 0;
        while ($record = $records->fetch(PDO::FETCH_ASSOC)) {
            if ($table === 'users') {
                if ($record['referred_by_user_id']) $referrals[$record['id']] = $record['referred_by_user_id'];
                $record['referred_by_user_id'] = $record['reset_token'] = $record['reset_expires_at'] = null;
            }
            if ($table === 'site_settings') $record['setting_key'] = $record['key'];
            $record = array_intersect_key($record, $columns);
            foreach ($record as $field => &$value) {
                if (is_bool($value)) $value = (int) $value;
                elseif ($value !== null && str_starts_with($columns[$field]['Type'], 'datetime')) {
                    $value = (new DateTimeImmutable($value))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s.v');
                }
            }
            unset($value);
            $fields = implode(', ', array_map(static fn (string $field) => "`$field`", array_keys($record)));
            $parameters = implode(', ', array_fill(0, count($record), '?'));
            sql("INSERT INTO `$table` ($fields) VALUES ($parameters)", array_values($record));
            $counts[$table]++;
        }
    }
    foreach ($referrals as $user => $referrer) sql('UPDATE users SET referred_by_user_id = ? WHERE id = ?', [$referrer, $user]);
    return $counts;
}

try {
    $sourceDsn = config('SOURCE_PG_DSN');
    if (!str_starts_with($sourceDsn, 'pgsql:')) fail(400, 'Set SOURCE_PG_DSN to a PostgreSQL PDO connection string.');
    $source = new PDO($sourceDsn, config('SOURCE_PG_USER'), config('SOURCE_PG_PASSWORD'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $source->beginTransaction();
    $source->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    $counts = atomic(fn () => migrateTables($source));
    $source->commit();
    fwrite(STDOUT, json($counts) . PHP_EOL);
} catch (Throwable $error) {
    if (isset($source) && $source->inTransaction()) $source->rollBack();
    $message = $error instanceof ApiError ? $error->getMessage() : 'Import failed. The destination transaction was rolled back.';
    if ($error instanceof PDOException) $message .= ' SQLSTATE ' . $error->getCode();
    fwrite(STDERR, $message . PHP_EOL);
    exit(1);
}
