import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupportSettingsUpdate,
  supportSettings,
  telegramHandle,
} from '../src/services/supportSettings.js';

test('preserves saved telegram handles and toggle states without overriding tambola_pro', () => {
  const stored = { telegram_handle: 'tambola_pro', whatsapp_enabled: false, whatsapp_number: '+12025550123' };
  const resolved = supportSettings(stored);
  assert.equal(resolved.telegram_handle, 'tambola_pro');
  assert.equal(resolved.whatsapp_number, stored.whatsapp_number);
  assert.equal(resolved.whatsapp_enabled, false);
  assert.equal(supportSettings({ ...resolved, telegram_handle: 'other_desk' }).telegram_handle, 'other_desk');
  const explicitPro = supportSettings({ ...stored, telegram_handle: 'tambola_pro', whatsapp_enabled: false, saved_by_admin: true });
  assert.equal(explicitPro.telegram_handle, 'tambola_pro');
  assert.equal(explicitPro.whatsapp_enabled, false);
  assert.equal('saved_by_admin' in explicitPro, false);
});

test('handles and pasted Telegram links save as usernames', () => {
  assert.equal(supportSettings().telegram_handle, 'tambola_win');
  for (const input of [
    '@tambola_win',
    'tambola_win',
    'https://t.me/tambola_win/',
    't.me/tambola_win',
    'https://telegram.me/s/tambola_win?start=help',
  ]) {
    assert.equal(telegramHandle(input), 'tambola_win');
  }
});

test('buildSupportSettingsUpdate normalizes formatted phone numbers and validates enabled channels', () => {
  const updated = buildSupportSettingsUpdate({
    whatsapp_enabled: true,
    whatsapp_number: '+91 93541-29334',
    telegram_enabled: true,
    telegram_handle: 'https://t.me/tambola_win?ref=admin',
    mega_jackpot_text: '  Live Tambola contests  ',
  });
  assert.deepEqual(updated, {
    whatsapp_enabled: true,
    whatsapp_number: '+919354129334',
    telegram_enabled: true,
    telegram_handle: 'tambola_win',
    mega_jackpot_text: 'Live Tambola contests',
  });

  assert.throws(
    () => buildSupportSettingsUpdate({ whatsapp_enabled: true, whatsapp_number: '123', telegram_enabled: false }),
    /WhatsApp number/
  );
  assert.throws(
    () => buildSupportSettingsUpdate({ whatsapp_enabled: false, telegram_enabled: true, telegram_handle: 'ab' }),
    /Telegram/
  );
  assert.throws(() => buildSupportSettingsUpdate({}), /No settings fields/);
});
