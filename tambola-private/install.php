<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/app.php';
try {
    secret();
    $schemaOnly = in_array('--schema-only', $argv, true);
    $admin = config('ADMIN_USERNAME');
    $password = config('ADMIN_PASSWORD');
    if (!$schemaOnly && ($admin === '' || strlen($admin) > 120 || strlen($password) < 12 || strlen($password) > 1024)) {
        fail(400, 'Set ADMIN_USERNAME and a password of at least 12 bytes in the private configuration.');
    }
    $schema = file_get_contents(__DIR__ . '/schema.sql');
    foreach (array_filter(array_map('trim', explode(';', $schema))) as $statement) db()->exec($statement);
    if (!$schemaOnly) {
        sql('INSERT INTO admin_users (username, password_hash) VALUES (?, ?) ON DUPLICATE KEY UPDATE username = VALUES(username)',
            [$admin, passwordDigest($password)]);
    }
    fwrite(STDOUT, $schemaOnly ? "TambolaWin MariaDB schema is ready.\n" : "TambolaWin MariaDB schema and admin account are ready.\n");
} catch (Throwable $error) {
    fwrite(STDERR, ($error instanceof ApiError ? $error->getMessage() : 'Install failed. Verify the database credentials and access permissions.') . PHP_EOL);
    exit(1);
}
