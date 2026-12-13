export const TELEGRAM_HANDLE = 'tambola_win';
export const DEFAULT_WHATSAPP_NUMBER = '919876543210';

export function supportLinks(settings = {}) {
  const links = [];
  const number = (settings.whatsapp_number || '').trim().replace(/[^\d]/g, '');
  if (settings.whatsapp_enabled !== false && /^\d{7,15}$/.test(number)) {
    links.push({
      channel: 'whatsapp',
      label: 'WhatsApp',
      subtitle: `+${number}`,
      href: `https://wa.me/${number}?text=Hello%20Tambola%20Win%20Pro%20Support!`,
    });
  }
  if (settings.telegram_enabled !== false) {
    const handle = (settings.telegram_handle || TELEGRAM_HANDLE).replace(/^@/, '');
    links.push({
      channel: 'telegram',
      label: 'Telegram',
      subtitle: `@${handle}`,
      href: `https://t.me/${handle}`,
    });
  }
  return links;
}
