<?php
declare(strict_types=1);

date_default_timezone_set('UTC');
ini_set('display_errors', '0');

final class ApiError extends RuntimeException
{
    public function __construct(public int $status, string $message, public array $details = [])
    {
        parent::__construct($message);
    }
}

function fail(int $status, string $message, array $details = []): never
{
    throw new ApiError($status, $message, $details);
}

function config(string $key, string $default = ''): string
{
    static $settings;
    if ($settings === null) {
        $gitLayout = is_file(dirname(__DIR__) . '/index.php');
        $file = $gitLayout ? dirname(__DIR__, 2) . '/tambola-config.php' : __DIR__ . '/config.php';
        $settings = is_file($file) ? require $file : [];
    }
    $value = getenv($key);
    return $value === false ? (string) ($settings[$key] ?? $default) : $value;
}

function db(): PDO
{
    static $pdo;
    if ($pdo === null) {
        $name = config('DB_NAME');
        $host = config('DB_HOST', 'localhost');
        $port = (int) config('DB_PORT', '3306');
        if (!preg_match('/^[a-zA-Z0-9_-]+$/D', $name) || str_contains($host, ';') || $port < 1 || $port > 65535) {
            fail(503, 'Configure the MariaDB connection before using the app.');
        }
        $pdo = new PDO("mysql:host=$host;port=$port;dbname=$name;charset=utf8mb4", config('DB_USER'), config('DB_PASSWORD'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+00:00'");
    }
    return $pdo;
}

function sql(string $statement, array $params = []): PDOStatement
{
    $query = db()->prepare($statement);
    $query->execute($params);
    return $query;
}

function row(string $statement, array $params = []): ?array
{
    return sql($statement, $params)->fetch() ?: null;
}

function rows(string $statement, array $params = []): array
{
    return sql($statement, $params)->fetchAll();
}

function insert(string $statement, array $params = []): int
{
    sql($statement, $params);
    return (int) db()->lastInsertId();
}

function atomic(callable $operation): mixed
{
    $pdo = db();
    for ($attempt = 1; ; $attempt++) {
        $pdo->beginTransaction();
        try {
            $result = $operation();
            $pdo->commit();
            return $result;
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if (!$error instanceof PDOException || !in_array((int) ($error->errorInfo[1] ?? 0), [1205, 1213], true) || $attempt >= 3) {
                throw $error;
            }
            usleep(20_000 * $attempt);
        }
    }
}

function duplicate(PDOException $error): bool
{
    return (int) ($error->errorInfo[1] ?? 0) === 1062;
}

function json(mixed $value): string
{
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function decoded(?string $value): array
{
    return $value === null ? [] : (json_decode($value, true, 512, JSON_THROW_ON_ERROR) ?? []);
}

function iso(?string $date): ?string
{
    return $date === null ? null : (new DateTimeImmutable($date))->format('Y-m-d\TH:i:s.v\Z');
}

function stamp(): string
{
    return (new DateTimeImmutable())->format('Y-m-d H:i:s.v');
}

function dates(array $record, array $fields = ['created_at', 'updated_at']): array
{
    foreach ($fields as $field) {
        if (isset($record[$field])) $record[$field] = iso($record[$field]);
    }
    return $record;
}

function paise(int|float|string $amount): int
{
    if (is_string($amount) && preg_match('/^(\d+)(?:\.(\d{1,2}))?$/D', $amount, $parts)) {
        return (int) $parts[1] * 100 + (int) str_pad($parts[2] ?? '', 2, '0');
    }
    return (int) round((float) $amount * 100);
}

function money(int $paise): string
{
    return sprintf('%d.%02d', intdiv($paise, 100), $paise % 100);
}

function inputText(array $body, string $field, string $default = '', int $limit = 255): string
{
    $value = $body[$field] ?? $default;
    if (!is_string($value) && !is_int($value)) fail(400, "Invalid $field.");
    $value = trim((string) $value);
    if (strlen($value) > $limit) fail(400, "The $field value is too long.");
    return $value;
}

function integer(mixed $value, int $min = 1, int $max = 2_147_483_647): int
{
    $number = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => $min, 'max_range' => $max]]);
    if ($number === false || is_bool($value)) fail(400, 'Invalid numeric value.');
    return $number;
}

function amount(mixed $value, int $min, int $max = 99_999_999_999_999): int
{
    if ((!is_numeric($value)) || !is_finite((float) $value) || (float) $value < 0 || (float) $value > $max / 100) {
        fail(400, 'Enter a valid amount.');
    }
    $cents = paise($value);
    if ($cents < $min || $cents > $max || $cents / 100 != (float) $value) {
        fail(400, 'Enter an amount within the allowed range with up to two decimal places.');
    }
    return $cents;
}

function setting(string $key): array
{
    return decoded(row('SELECT value FROM site_settings WHERE setting_key = ?', [$key])['value'] ?? null);
}

function putSetting(string $key, array $value): void
{
    sql('INSERT INTO site_settings (setting_key, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [$key, json($value)]);
}

function lockSetting(string $key): array
{
    sql("INSERT INTO site_settings (setting_key, value) VALUES (?, '{}') ON DUPLICATE KEY UPDATE setting_key = VALUES(setting_key)", [$key]);
    return decoded(row('SELECT value FROM site_settings WHERE setting_key = ? FOR UPDATE', [$key])['value']);
}

function walletBalances(array $user): array
{
    return ['deposit_balance' => (float) $user['deposit_balance'], 'winning_balance' => (float) $user['winning_balance']];
}

function walletUser(int $id, bool $lock = false): array
{
    $user = row('SELECT * FROM users WHERE id = ?' . ($lock ? ' FOR UPDATE' : ''), [$id]);
    if (!$user || $user['status'] !== 'ACTIVE') fail(403, 'This account is not active.');
    return $user;
}

function transactionView(array $transaction): array
{
    unset($transaction['quote_id'], $transaction['deposit_reference'], $transaction['purchase_request_id']);
    $transaction['amount'] = (float) $transaction['amount'];
    $transaction['usdt_quote'] = isset($transaction['usdt_quote']) ? decoded($transaction['usdt_quote']) : null;
    $transaction['merchant_commission'] = isset($transaction['merchant_commission']) ? (float) $transaction['merchant_commission'] : null;
    return dates($transaction);
}

function walletEntry(int $userId, string $type, int $cents, ?string $reference = null, ?string $note = null): int
{
    return insert("INSERT INTO wallet_transactions (user_id, txn_type, amount, reference_code, admin_note, status)
                   VALUES (?, ?, ?, ?, ?, 'COMPLETED')", [$userId, $type, money($cents), $reference, $note]);
}

function limitRequests(string $action, int $limit, int $seconds): void
{
    $scope = hash('sha256', $action . '|' . ($_SERVER['REMOTE_ADDR'] ?? 'local'));
    $window = intdiv(time(), $seconds) * $seconds;
    $attempts = atomic(function () use ($scope, $window): int {
        sql('INSERT INTO rate_limits VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE
             attempts = IF(window_started = VALUES(window_started), attempts + 1, 1), window_started = VALUES(window_started)', [$scope, $window]);
        return (int) row('SELECT attempts FROM rate_limits WHERE scope = ?', [$scope])['attempts'];
    });
    if ($attempts > $limit) fail(429, 'Too many requests. Try again later.');
}

function respond(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Expires: 0');
    echo json($payload);
    exit;
}
