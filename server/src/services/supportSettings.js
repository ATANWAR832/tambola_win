export const DEFAULT_SUPPORT_SETTINGS = {
  whatsapp_enabled: true,
  whatsapp_number: '919876543210',
  telegram_enabled: true,
  telegram_handle: 'tambola_win',
  mega_jackpot_text: 'Daily 5Cr Pool is Active',
};

export function normalizeWhatsappNumber(value) {
  return String(value ?? '').trim().replace(/[\s()-]+/g, '');
}

export function telegramHandle(value) {
  return String(value ?? '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:t|telegram)\.me\/(?:s\/)?/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^[@/]+|\/+$/g, '');
}

export function supportSettings(stored = {}) {
  const { saved_by_admin: savedByAdmin, ...cleanStored } = stored || {};
  const settings = { ...DEFAULT_SUPPORT_SETTINGS, ...cleanStored };
  const handle = telegramHandle(settings.telegram_handle || DEFAULT_SUPPORT_SETTINGS.telegram_handle);
  // Upgrade the previous support pair until the next admin save persists explicit settings.
  if (!savedByAdmin && handle.toLowerCase() === 'tambola_pro') {
    settings.telegram_handle = DEFAULT_SUPPORT_SETTINGS.telegram_handle;
    if (/^\+?\d{7,15}$/.test(normalizeWhatsappNumber(cleanStored.whatsapp_number))) {
      settings.whatsapp_enabled = true;
    }
  } else {
    settings.telegram_handle = handle || DEFAULT_SUPPORT_SETTINGS.telegram_handle;
  }
  return settings;
}

const SETTING_FIELDS = [
  'whatsapp_enabled',
  'whatsapp_number',
  'telegram_enabled',
  'telegram_handle',
  'mega_jackpot_text',
];

/**
 * Validate and normalize admin support/banner settings before persisting.
 */
export function buildSupportSettingsUpdate(body = {}, current = {}) {
  if (!body || typeof body !== 'object' || !SETTING_FIELDS.some((field) => field in body)) {
    throw Object.assign(new Error('No settings fields were received.'), { status: 400 });
  }
  const base = supportSettings(current);
  const whatsappEnabled = Boolean(body?.whatsapp_enabled ?? base.whatsapp_enabled);
  const telegramEnabled = Boolean(body?.telegram_enabled ?? base.telegram_enabled);
  const whatsappNumber = normalizeWhatsappNumber(body?.whatsapp_number ?? base.whatsapp_number);
  const telegram = telegramHandle(body?.telegram_handle ?? base.telegram_handle);
  const megaJackpotText = String(body?.mega_jackpot_text ?? base.mega_jackpot_text).trim();

  if (whatsappNumber.length > 32 || (whatsappEnabled && !/^\+?\d{7,15}$/.test(whatsappNumber))) {
    throw Object.assign(new Error('Enter a valid WhatsApp number (7 to 15 digits with country code).'), {
      status: 400,
    });
  }
  if (telegramEnabled && !/^[A-Za-z0-9_]{4,32}$/.test(telegram)) {
    throw Object.assign(new Error('Enter a valid Telegram username or t.me link.'), { status: 400 });
  }
  if (megaJackpotText.length > 160) {
    throw Object.assign(new Error('Hero Mega Jackpot Text must be 160 characters or fewer.'), { status: 400 });
  }

  return {
    whatsapp_enabled: whatsappEnabled,
    whatsapp_number: whatsappNumber,
    telegram_enabled: telegramEnabled,
    telegram_handle: telegram,
    mega_jackpot_text: megaJackpotText,
  };
}
