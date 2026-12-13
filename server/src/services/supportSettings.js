export const DEFAULT_SUPPORT_SETTINGS = {
  whatsapp_enabled: true,
  whatsapp_number: '919876543210',
  telegram_enabled: true,
  telegram_handle: 'tambola_win',
  mega_jackpot_text: 'Daily 5Cr Pool is Active',
};

export function telegramHandle(value) {
  return String(value).trim().replace(/^(?:(?:https?:\/\/)?t\.me\/|@)/i, '').replace(/\/$/, '');
}

export function supportSettings(stored = {}) {
  const settings = { ...DEFAULT_SUPPORT_SETTINGS, ...stored };
  const handle = telegramHandle(settings.telegram_handle || DEFAULT_SUPPORT_SETTINGS.telegram_handle);
  // Upgrade the previous support pair until the next admin save persists the new settings.
  if (handle.toLowerCase() === 'tambola_pro') {
    settings.telegram_handle = DEFAULT_SUPPORT_SETTINGS.telegram_handle;
    if (/^\+?\d{7,15}$/.test(stored.whatsapp_number)) settings.whatsapp_enabled = true;
  } else {
    settings.telegram_handle = handle;
  }
  return settings;
}
