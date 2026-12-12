<?php
declare(strict_types=1);

$privateDir = is_file(__DIR__ . '/tambola-private/app.php') ? __DIR__ . '/tambola-private' : dirname(__DIR__) . '/tambola-private';
require_once $privateDir . '/app.php';
require_once $privateDir . '/routes.php';

header('X-Content-Type-Options: nosniff');
header('Cross-Origin-Opener-Policy: same-origin-allow-popups');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Frame-Options: SAMEORIGIN');

$path = rtrim(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/', '/') ?: '/';
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($path === '/api' || str_starts_with($path, '/api/')) {
    try {
        routeApi($method, $path);
    } catch (ApiError $error) {
        respond(['error' => $error->getMessage()] + $error->details, $error->status);
    } catch (PDOException $error) {
        if (duplicate($error)) respond(['error' => 'This operation was already recorded.'], 409);
        error_log('Tambola database operation failed: SQLSTATE ' . $error->getCode());
        respond(['error' => 'The database is temporarily unavailable.'], 503);
    } catch (Throwable $error) {
        error_log('Tambola request failed: ' . $error::class . ' at ' . basename($error->getFile()) . ':' . $error->getLine());
        respond(['error' => 'Unable to complete this request.'], 500);
    }
}

if (!in_array($path, ['/', '/admin', '/index.php', '/index.html'], true)) {
    http_response_code(404);
    exit('Page not found.');
}
$html = is_file(__DIR__ . '/index.html') ? file_get_contents(__DIR__ . '/index.html') : false;
if ($html === false) {
    http_response_code(503);
    exit('Upload the completed TambolaWin Hostinger build.');
}
$firebase = [
    'apiKey' => config('FIREBASE_API_KEY'), 'authDomain' => config('FIREBASE_AUTH_DOMAIN'),
    'projectId' => config('FIREBASE_PROJECT_ID'), 'appId' => config('FIREBASE_APP_ID'),
];
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
if (!in_array('', $firebase, true)) {
    $settings = json_encode($firebase, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR);
    $html = str_replace('</head>', "<script>window.tambolaFirebaseConfig=$settings;</script></head>", $html);
}
echo $html;
