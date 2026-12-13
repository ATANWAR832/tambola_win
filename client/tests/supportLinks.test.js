import test from 'node:test';
import assert from 'node:assert/strict';
import { supportLinks } from '../src/utils/supportLinks.js';

test('support opens WhatsApp and the Telegram channel directly', () => {
  const links = supportLinks({ whatsapp_number: '+12025550123' });
  assert.deepEqual(links.map((link) => link.label), ['WhatsApp', 'Telegram']);
  assert.equal(links[0].href, 'https://wa.me/12025550123?text=Hello%20Tambola%20Win%20Pro%20Support!');
  assert.equal(links[1].href, 'https://t.me/tambola_win');
});

test('support respects admin choices and skips missing numbers', () => {
  assert.deepEqual(supportLinks({ telegram_enabled: false }), []);
  const settings = { whatsapp_number: '12025550123', whatsapp_enabled: false, telegram_handle: '@other_desk' };
  assert.deepEqual(supportLinks(settings).map((link) => link.href), ['https://t.me/other_desk']);
  assert.deepEqual(supportLinks({ ...settings, telegram_enabled: false }), []);
});
