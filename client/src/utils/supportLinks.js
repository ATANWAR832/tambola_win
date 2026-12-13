export const TELEGRAM_HANDLE = 'tambola_win';

export function supportLinks(settings = {}) {
  const links = [];
  const number = (settings.whatsapp_number || '').trim().replace(/^\+/, '');
  if (settings.whatsapp_enabled !== false && /^\d{7,15}$/.test(number)) {
    links.push({
      channel: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/${number}?text=Hello%20Tambola%20Win%20Pro%20Support!`,
    });
  }
  if (settings.telegram_enabled !== false) {
    const handle = (settings.telegram_handle || TELEGRAM_HANDLE).replace(/^@/, '');
    links.push({ channel: 'telegram', label: 'Telegram', href: `https://t.me/${handle}` });
  }
  return links;
}
