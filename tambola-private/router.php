<?php
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$parent = dirname(__DIR__);
$root = is_file($parent . '/index.php') ? $parent : realpath($parent . '/public_html');
$file = realpath($root . $path);
if ($file && str_starts_with($path, '/assets/') && str_starts_with($file, $root . DIRECTORY_SEPARATOR) && is_file($file)) return false;
require $root . '/index.php';
