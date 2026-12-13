<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/../tambola-private/app.php';

db()->exec('CREATE TEMPORARY TABLE test_settings LIKE site_settings');
db()->exec('CREATE TEMPORARY TABLE site_settings LIKE test_settings');

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

check(supportSettings()['telegram_handle'] === 'tambola_win', 'Incorrect default Telegram destination.');
putSetting('support_widgets', ['telegram_handle' => 'tambola_pro', 'telegram_enabled' => true,
    'whatsapp_number' => '+12025550123', 'whatsapp_enabled' => false]);
$settings = supportSettings();
check($settings['telegram_handle'] === 'tambola_win' && $settings['telegram_enabled'], 'Old Telegram handle was not replaced.');
check($settings['whatsapp_enabled'] && $settings['whatsapp_number'] === '+12025550123', 'Saved WhatsApp number missing.');
supportSettings(['whatsapp_enabled' => false]);
check(!supportSettings()['whatsapp_enabled'], 'Subsequent admin changes must persist.');
check(supportSettings(['telegram_handle' => 'https://t.me/tambola_win/'])['telegram_handle'] === 'tambola_win', 'Invalid Telegram link parsing.');
check(supportSettings(['telegram_handle' => '@custom_desk'])['telegram_handle'] === 'custom_desk', 'Custom settings must still work.');
check(supportSettings(['whatsapp_enabled' => true, 'whatsapp_number' => '+91 93541-29334', 'telegram_handle' => 'https://telegram.me/s/tambola_win?ref=test'])['whatsapp_number'] === '+919354129334', 'Formatted WhatsApp numbers must normalize cleanly.');
supportSettings(['telegram_handle' => 'tambola_pro', 'whatsapp_enabled' => false]);
$reloadedPro = supportSettings();
check($reloadedPro['telegram_handle'] === 'tambola_pro' && !$reloadedPro['whatsapp_enabled'], 'Explicitly saved tambola_pro must persist on reload.');
echo "Support settings checks passed.\n";
