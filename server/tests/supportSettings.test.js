import test from 'node:test';
import assert from 'node:assert/strict';
import { supportSettings, telegramHandle } from '../src/services/supportSettings.js';

test('existing support settings switch to the new Telegram link and saved WhatsApp number', () => {
  const stored = { telegram_handle: 'tambola_pro', whatsapp_enabled: false, whatsapp_number: '+12025550123' };
  const updated = supportSettings(stored);
  assert.equal(updated.telegram_handle, 'tambola_win');
  assert.equal(updated.whatsapp_number, stored.whatsapp_number);
  assert.equal(updated.whatsapp_enabled, true);
  assert.equal(supportSettings({ ...updated, whatsapp_enabled: false }).whatsapp_enabled, false);
  assert.equal(supportSettings({ ...stored, telegram_handle: 'other_desk' }).whatsapp_enabled, false);
});

test('handles and pasted Telegram links save as usernames', () => {
  assert.equal(supportSettings().telegram_handle, 'tambola_win');
  for (const input of ['@tambola_win', 'tambola_win', 'https://t.me/tambola_win/', 't.me/tambola_win']) {
    assert.equal(telegramHandle(input), 'tambola_win');
  }
});
