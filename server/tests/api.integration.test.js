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
import { isValidTambolaGrid } from '../src/utils/tambola.js';

let server;
let baseUrl;
let createdUserId;
let createdRoomId;
let playerToken;
let adminToken;
let demoUserDepositBefore;

before(async () => {
  await seedDatabase();
  const demoRes = await pool.query('SELECT deposit_balance FROM users WHERE email = $1', [
    'player@tambolawin.com',
  ]);
  demoUserDepositBefore = Number(demoRes.rows[0].deposit_balance);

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
    assert.equal(reg.data.user.deposit_balance, 50); // Referral bonus
    createdUserId = reg.data.user.id;
    playerToken = reg.data.token;

    // Submit deposit request
    const dep = await apiJson('/api/wallet/deposit', {
      method: 'POST',
      token: playerToken,
      body: { rail: 'UPI', amount: 500, reference_code: 'UTR9988776655' },
    });
    assert.equal(dep.status, 201);
    const txnId = dep.data.transaction.id;

    // Admin login rejects invalid password and succeeds with valid username + password
    const badAdmLogin = await apiJson('/api/admin/login', {
      method: 'POST',
      body: {
        username: process.env.ADMIN_USERNAME || 'tambola_win26',
        password: 'wrong-password',
      },
    });
    assert.equal(badAdmLogin.status, 401);

    const admLogin = await apiJson('/api/admin/login', {
      method: 'POST',
      body: {
        username: process.env.ADMIN_USERNAME || 'tambola_win26',
        password: process.env.ADMIN_PASSWORD || 'TambolaAdmin@2026',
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
    assert.equal(me.data.user.deposit_balance, 550);
  });

  it('creates room, buys valid tickets, rejects bogus claim, calls numbers, and credits valid claim', async () => {
    const createRoom = await apiJson('/api/admin/rooms', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'E2E Test Arena',
        tier: 'STARTER',
        max_tickets: 100,
        starts_in_mins: 0,
        auto_draw: false,
      },
    });
    assert.equal(createRoom.status, 201);
    createdRoomId = createRoom.data.room.id;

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
    assert.equal(buy.data.balances.deposit_balance, 500);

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
  });
});
