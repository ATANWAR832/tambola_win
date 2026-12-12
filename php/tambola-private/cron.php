<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/app.php';
try {
    $until = microtime(true) + (in_array('--watch-minute', $argv, true) ? 54 : 0);
    do {
        tickDraws();
        if (microtime(true) >= $until) break;
        sleep(1);
    } while (microtime(true) < $until);
    if (random_int(1, 20) === 1) sql('DELETE FROM rate_limits WHERE window_started < ?', [time() - 86400]);
} catch (Throwable $error) {
    fwrite(STDERR, 'Tambola draw tick failed: ' . $error::class . PHP_EOL);
    exit(1);
}
