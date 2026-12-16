import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { seedDatabase } from '../src/db/seed.js';
import { generateTotpCode } from '../src/utils/crypto.js';
import { isValidTambolaGrid } from '../src/utils/tambola.js';

let server;
let baseUrl;
let createdUserId;
let createdUserReferralCode;
let createdRoomId;
let secondRoomId;
let playerToken;
let referrerToken;
let adminToken;
let demoUserDepositBefore;
let supportSettingsBefore;

before(async () => {
  await seedDatabase();
  const demoRes = await pool.query('SELECT deposit_balance FROM users WHERE email = $1', [
    'player@tambolawin.com',
  ]);
  demoUserDepositBefore = Number(demoRes.rows[0].deposit_balance);
  const settingsRes = await pool.query(`SELECT value FROM site_settings WHERE key = 'support_widgets'`);
  supportSettingsBefore = settingsRes.rows[0]?.value || null;

  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (createdRoomId) {
    await pool.query('DELETE FROM contest_rooms WHERE id = $1', [createdRoomId]);
  }
  if (secondRoomId) {
    await pool.query('DELETE FROM contest_rooms WHERE id = $1', [secondRoomId]);
  }
  if (createdUserReferralCode) {
    await pool.query("DELETE FROM wallet_transactions WHERE reference_code = $1 AND txn_type = 'REFERRAL_BONUS'", [
      createdUserReferralCode,
    ]);
  }
  if (createdUserId) {
    await pool.query('DELETE FROM users WHERE id = $1', [createdUserId]);
  }
  // Restore demo user balance if referral bonus was credited during test
  if (Number.isFinite(demoUserDepositBefore)) {
    await pool.query('UPDATE users SET deposit_balance = $1 WHERE email = $2', [
      demoUserDepositBefore,
      'player@tambolawin.com',
    ]);
  }
  if (supportSettingsBefore) {
    await pool.query(`UPDATE site_settings SET value = $1::jsonb WHERE key = 'support_widgets'`, [
      JSON.stringify(supportSettingsBefore),
    ]);
  }
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

async function apiJson(urlPath, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('Full-Stack Express + PostgreSQL Integration Flow', () => {
  it('serves built React SPA HTML and health endpoint', async () => {
    const health = await apiJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Tambola Win Pro/);

    const adminHtmlRes = await fetch(`${baseUrl}/admin`);
    assert.equal(adminHtmlRes.status, 200);
    const adminHtml = await adminHtmlRes.text();
    assert.match(adminHtml, /Tambola Win Pro/);
  });

  it('registers player with referral code, logs in, and handles wallet deposit + admin approval', async () => {
    const email = `e2e_${Date.now()}@example.com`;
    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'E2E Tester',
        country_code: '+91',
        mobile: '9988776655',
        referral_code: 'TWP4821',
        email,
        password: 'TestPassword@123',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.deposit_balance, 0); // No signup bonus on referral registration
    createdUserId = reg.data.user.id;
    createdUserReferralCode = reg.data.user.referral_code;
    playerToken = reg.data.token;

    const demoLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'player@tambolawin.com', password: 'Player@123' },
    });
    assert.equal(demoLogin.status, 200);
    referrerToken = demoLogin.data.token;
    assert.equal(demoLogin.data.user.deposit_balance, demoUserDepositBefore); // Referrer receives nothing at signup

    // Submit deposit request
    const dep = await apiJson('/api/wallet/deposit', {
      method: 'POST',
      token: playerToken,
      body: { rail: 'UPI', amount: 500, reference_code: 'UTR9988776655' },
    });
    assert.equal(dep.status, 201);
    const txnId = dep.data.transaction.id;

    // Admin login with real TOTP
    const totp = generateTotpCode(process.env.ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXP');
    const admLogin = await apiJson('/api/admin/login', {
      method: 'POST',
      body: {
        username: process.env.ADMIN_USERNAME || 'tambola_win26',
        password: process.env.ADMIN_PASSWORD || 'TambolaAdmin@2026',
        totp_code: totp,
      },
    });
    assert.equal(admLogin.status, 200);
    adminToken = admLogin.data.token;

    // Admin approves deposit
    const approve = await apiJson(`/api/admin/transactions/${txnId}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision: 'APPROVE' },
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.data.transaction.status, 'APPROVED');

    const me = await apiJson('/api/auth/me', { token: playerToken });
    assert.equal(me.data.user.deposit_balance, 500);
  });

  it('schedules and reschedules rooms with unlimited hours, minutes, and seconds', async () => {
    const sentCreate = Date.now();
    const createRes = await apiJson('/api/admin/rooms', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'Unlimited Timer Contest',
        starts_in_seconds: 12334 * 60,
        draw_interval_sec: 6,
      },
    });
    assert.equal(createRes.status, 201);
    const timerRoom = createRes.data.room;

    try {
      const baseCreate = Date.parse(timerRoom.starts_at) - 12334 * 60_000;
      assert.ok(baseCreate >= sentCreate - 500 && baseCreate <= Date.now() + 500);

      for (const [body, expectedSeconds] of [
        [{ starts_in_seconds: 420 * 3600 }, 420 * 3600],
        [{ starts_in_seconds: 3_600_000_001 }, 3_600_000_001],
        [{ starts_in_mins: 420 }, 25_200],
        [{ starts_in_seconds: 421 }, 421],
      ]) {
        const sentUpdate = Date.now();
        const upd = await apiJson(`/api/admin/rooms/${timerRoom.id}`, {
          method: 'PATCH',
          token: adminToken,
          body,
        });
        assert.equal(upd.status, 200);
        const baseUpd = Date.parse(upd.data.room.starts_at) - expectedSeconds * 1000;
        assert.ok(baseUpd >= sentUpdate - 500 && baseUpd <= Date.now() + 500);
      }

      for (const bad of [0, -1, 1.5, 1e12]) {
        const badRes = await apiJson(`/api/admin/rooms/${timerRoom.id}`, {
          method: 'PATCH',
          token: adminToken,
          body: { starts_in_seconds: bad },
        });
        assert.equal(badRes.status, 400);
      }
    } finally {
      await pool.query('DELETE FROM contest_rooms WHERE id = $1', [timerRoom.id]);
    }
  });

  it('creates room, buys valid tickets, rejects bogus claim, calls numbers, and credits valid claim', async () => {
    const createRoom = await apiJson('/api/admin/rooms', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'E2E Test Arena',
        tier: 'STARTER',
        max_tickets: 10,
        starts_in_seconds: 300,
        auto_draw: false,
      },
    });
    assert.equal(createRoom.status, 201);
    createdRoomId = createRoom.data.room.id;

    // Buying more than 1 ticket in one request must fail
    const bulkBuy = await apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST',
      token: playerToken,
      body: { quantity: 2 },
    });
    assert.equal(bulkBuy.status, 400);

    // Buy 1 ticket (cost ₹50)
    const buy = await apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST',
      token: playerToken,
      body: { quantity: 1 },
    });
    assert.equal(buy.status, 201);
    assert.equal(buy.data.tickets.length, 1);
    const ticket = buy.data.tickets[0];
    assert.equal(isValidTambolaGrid(ticket.grid), true);
    assert.equal(buy.data.balances.deposit_balance, 450);

    // Buying a second ticket in the same room must fail
    const repeatBuy = await apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST',
      token: playerToken,
      body: { quantity: 1 },
    });
    assert.equal(repeatBuy.status, 409);

    // Referrer earns 5% of ticket purchase (5% of ₹50 = ₹2.50); buyer earns nothing
    let referrerMe = await apiJson('/api/auth/me', { token: referrerToken });
    assert.equal(referrerMe.status, 200);
    assert.equal(referrerMe.data.user.deposit_balance, Number((demoUserDepositBefore + 2.5).toFixed(2)));

    // Player can still buy 1 ticket in a different room (cost ₹100)
    const createSecondRoom = await apiJson('/api/admin/rooms', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'E2E Second Arena',
        tier: 'SILVER',
        max_tickets: 10,
        starts_in_seconds: 300,
        auto_draw: false,
      },
    });
    assert.equal(createSecondRoom.status, 201);
    secondRoomId = createSecondRoom.data.room.id;

    const buySecondRoom = await apiJson(`/api/rooms/${secondRoomId}/buy`, {
      method: 'POST',
      token: playerToken,
      body: { quantity: 1 },
    });
    assert.equal(buySecondRoom.status, 201);
    assert.equal(buySecondRoom.data.balances.deposit_balance, 350);

    // Total 5% commission across 2 tickets (₹50 + ₹100 = ₹150 total) = ₹7.50 to referrer
    referrerMe = await apiJson('/api/auth/me', { token: referrerToken });
    assert.equal(referrerMe.status, 200);
    assert.equal(referrerMe.data.user.deposit_balance, Number((demoUserDepositBefore + 7.5).toFixed(2)));
    const referredEntry = referrerMe.data.referrals.find((r) => r.id === createdUserId);
    assert.ok(referredEntry);
    assert.equal(referredEntry.tickets_bought, 2);
    assert.equal(referredEntry.commission_earned, 7.5);
    assert.ok(referrerMe.data.stats.total_referral_commission >= 7.5);
    const startRes = await apiJson(`/api/admin/rooms/${createdRoomId}/action`, {
      method: 'POST',
      token: adminToken,
      body: { action: 'START' },
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.data.room.status, 'LIVE');

    // Bogus claim before numbers are called must fail
    const bogus = await apiJson(`/api/rooms/${createdRoomId}/claim`, {
      method: 'POST',
      token: playerToken,
      body: { ticket_id: ticket.id, prize_key: 'TOP_LINE' },
    });
    assert.equal(bogus.status, 400);

    // Set called_numbers in DB to top row numbers for deterministic claim test
    const topNums = ticket.grid[0].filter((n) => n !== null);
    await pool.query(
      `UPDATE contest_rooms SET called_numbers = $1::jsonb, current_ball = $2 WHERE id = $3`,
      [JSON.stringify(topNums), topNums[topNums.length - 1], createdRoomId]
    );

    const validClaim = await apiJson(`/api/rooms/${createdRoomId}/claim`, {
      method: 'POST',
      token: playerToken,
      body: { ticket_id: ticket.id, prize_key: 'TOP_LINE' },
    });
    assert.equal(validClaim.status, 201);
    assert.ok(validClaim.data.balances.winning_balance > 0);

    const winnersFeed = await apiJson('/api/public/winners');
    assert.equal(winnersFeed.status, 200);
    assert.ok(Array.isArray(winnersFeed.data.winners));
    assert.ok(winnersFeed.data.winners.some((w) => w.prize_label === 'Top Line' && w.payout_amount > 0));

    // Admin overview, users, finance merchant CRUD, support & settings checks
    const overview = await apiJson('/api/admin/overview', { token: adminToken });
    assert.equal(overview.status, 200);
    assert.ok(overview.data.stats.total_users >= 1);

    const merchantRes = await apiJson('/api/admin/merchants', {
      method: 'POST',
      token: adminToken,
      body: {
        provider: 'PhonePe Business',
        merchant_name: 'E2E Merchant',
        upi_or_address: 'e2e@ybl',
      },
    });
    assert.equal(merchantRes.status, 201);

    const delMerchant = await apiJson(`/api/admin/merchants/${merchantRes.data.merchant.id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delMerchant.status, 200);

    // Save settings via POST (primary) and verify PUT compatibility + persistence on public endpoint
    const savePost = await apiJson('/api/admin/settings', {
      method: 'POST',
      token: adminToken,
      body: {
        whatsapp_enabled: true,
        whatsapp_number: '+91 93541 29334',
        telegram_enabled: false,
        telegram_handle: 'https://t.me/tambola_win?ref=test',
        mega_jackpot_text: 'Live Tambola contests',
      },
    });
    assert.equal(savePost.status, 200);
    assert.deepEqual(savePost.data.settings, {
      whatsapp_enabled: true,
      whatsapp_number: '+919354129334',
      telegram_enabled: false,
      telegram_handle: 'tambola_win',
      mega_jackpot_text: 'Live Tambola contests',
    });

    const pubSettingsRes = await fetch(`${baseUrl}/api/public/settings`);
    assert.equal(pubSettingsRes.status, 200);
    assert.match(pubSettingsRes.headers.get('cache-control') || '', /no-store/i);
    const pubSettingsData = await pubSettingsRes.json();
    assert.equal(pubSettingsData.settings.whatsapp_number, '+919354129334');
    assert.equal(pubSettingsData.settings.telegram_enabled, false);
    assert.equal(pubSettingsData.settings.mega_jackpot_text, 'Live Tambola contests');

    const emptyPut = await apiJson('/api/admin/settings', {
      method: 'POST',
      token: adminToken,
      body: {},
    });
    assert.equal(emptyPut.status, 400);

    const savePut = await apiJson('/api/admin/settings', {
      method: 'PUT',
      token: adminToken,
      body: { telegram_enabled: true, telegram_handle: 'tambola_pro' },
    });
    assert.equal(savePut.status, 200);
    assert.equal(savePut.data.settings.telegram_enabled, true);
    assert.equal(savePut.data.settings.telegram_handle, 'tambola_pro');

    // Reloading public and admin settings must keep explicit tambola_pro after admin save
    const reloadPublic = await apiJson('/api/public/settings');
    assert.equal(reloadPublic.status, 200);
    assert.equal(reloadPublic.data.settings.telegram_handle, 'tambola_pro');
    const reloadAdmin = await apiJson('/api/admin/settings', { token: adminToken });
    assert.equal(reloadAdmin.status, 200);
    assert.equal(reloadAdmin.data.settings.telegram_handle, 'tambola_pro');
  });
});
