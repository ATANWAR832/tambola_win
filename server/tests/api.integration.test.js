import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { seedDatabase } from '../src/db/seed.js';
import { processScheduledStart } from '../src/services/drawEngine.js';
import { isValidTambolaGrid } from '../src/utils/tambola.js';
import { hashPassword } from '../src/utils/crypto.js';

let server;
let baseUrl;
let createdUserId;
let createdRoomId;
let playerToken;
let adminToken;
let testAdmin;
const testAdminPassword = 'IntegrationTest@123';
let demoUserDepositBefore;

before(async () => {
  await seedDatabase();
  const demoRes = await pool.query('SELECT deposit_balance FROM users WHERE email = $1', [
    'player@tambolawin.com',
  ]);
  demoUserDepositBefore = Number(demoRes.rows[0].deposit_balance);
  const admin = await pool.query(
    'INSERT INTO admin_users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
    [`e2e_admin_${Date.now()}`, hashPassword(testAdminPassword)]
  );
  [testAdmin] = admin.rows;

  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (testAdmin) await pool.query('DELETE FROM admin_users WHERE id = $1', [testAdmin.id]);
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
        username: testAdmin.username,
        password: 'wrong-password',
      },
    });
    assert.equal(badAdmLogin.status, 401);

    const admLogin = await apiJson('/api/admin/login', {
      method: 'POST',
      body: {
        username: testAdmin.username,
        password: testAdminPassword,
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

  it('schedules and reschedules in seconds while supporting legacy minutes', async () => {
    const before = Date.now();
    const created = await apiJson('/api/admin/rooms', {
      method: 'POST', token: adminToken,
      body: { title: 'Timer test', starts_in_seconds: 420 * 3600, draw_interval_sec: 420 },
    });
    assert.equal(created.status, 201);
    const room = created.data.room;
    try {
      const start = Date.parse(room.starts_at) - 420 * 3_600_000;
      assert.ok(start >= before - 50 && start <= Date.now() + 50);
      assert.equal(room.draw_interval_sec, 420);
      const update = (body) => apiJson(`/api/admin/rooms/${room.id}`, { method: 'PATCH', token: adminToken, body });
      assert.equal((await update({ max_tickets: 100 })).data.room.starts_at, room.starts_at);
      for (const [body, seconds] of [
        [{ starts_in_mins: 420 }, 25_200],
        [{ starts_in_seconds: 3_600_000_001 }, 3_600_000_001],
        [{ starts_in_seconds: 421 }, 421],
      ]) {
        const sent = Date.now();
        const result = await update(body);
        assert.equal(result.status, 200);
        const scheduled = Date.parse(result.data.room.starts_at) - seconds * 1000;
        assert.ok(scheduled >= sent - 50 && scheduled <= Date.now() + 50);
      }
      for (const value of [0, -1, 1.5, 1e12]) {
        assert.equal((await update({ starts_in_seconds: value })).status, 400);
      }
    } finally {
      await pool.query('DELETE FROM contest_rooms WHERE id = $1', [room.id]);
    }
  });

  it('creates room, buys valid tickets, rejects bogus claim, calls numbers, and credits valid claim', async () => {
    const createRoom = await apiJson('/api/admin/rooms', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'E2E Test Arena',
        tier: 'STARTER',
        max_tickets: 100,
        starts_in_mins: 5,
        auto_draw: false,
      },
    });
    assert.equal(createRoom.status, 201);
    createdRoomId = createRoom.data.room.id;
    assert.equal(createRoom.data.room.single_prize_per_player, true);
    assert.equal(createRoom.data.room.prizes_config.length, 8);

    const update = await apiJson(`/api/admin/rooms/${createdRoomId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { title: 'Renamed E2E Contest', max_tickets: 11, starts_in_mins: 15 },
    });
    assert.equal(update.status, 200);
    assert.equal(update.data.room.max_tickets, 11);
    assert.equal(update.data.room.min_tickets_to_start, 6);
    assert.ok(new Date(update.data.room.starts_at).getTime() > Date.now() + 14 * 60_000);
    assert.equal(Number(update.data.room.prize_pool), 0);
    const lobby = await apiJson('/api/rooms');
    assert.equal(lobby.data.rooms.find((room) => room.id === createdRoomId).title, 'Renamed E2E Contest');

    for (const limits of [{ starts_in_mins: 0 }, { starts_in_seconds: -1 }, { max_tickets: 601 }]) {
      const invalid = await apiJson('/api/admin/rooms', {
        method: 'POST',
        token: adminToken,
        body: { title: 'Invalid E2E Contest', ...limits },
      });
      assert.equal(invalid.status, 400);
    }

    const buy = await apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST', token: playerToken, body: { quantity: 1 },
    });
    assert.equal(buy.status, 201);
    assert.equal(buy.data.room.total_collection, 50);
    assert.equal(buy.data.room.merchant_commission, 15);
    assert.equal(buy.data.room.prize_pool, 35);
    assert.equal(buy.data.tickets.length, 1);
    const ticket = buy.data.tickets[0];
    assert.equal(isValidTambolaGrid(ticket.grid), true);
    assert.equal(buy.data.balances.deposit_balance, 500);

    const action = (action) => apiJson(`/api/admin/rooms/${createdRoomId}/action`, {
      method: 'POST', token: adminToken, body: { action },
    });
    const buyMore = (quantity) => apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST', token: playerToken, body: { quantity },
    });
    assert.equal((await buyMore(4)).data.room.tickets_sold, 5);
    const early = await action('START');
    assert.equal(early.status, 409);
    assert.match(early.data.error, /6 tickets .*50%/);
    assert.equal((await action('CALL_NEXT')).status, 409);
    assert.equal((await buyMore(1)).data.room.tickets_sold, 6);
    const start = await action('START');
    assert.equal(start.data.room.status, 'LIVE');
    assert.ok(start.data.room.finalized_at);
    const liveReschedule = await apiJson(`/api/admin/rooms/${createdRoomId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { starts_in_mins: 10 },
    });
    assert.equal(liveReschedule.status, 409);

    const closedBuy = await apiJson(`/api/rooms/${createdRoomId}/buy`, {
      method: 'POST',
      token: playerToken,
      body: { quantity: 1 },
    });
    assert.equal(closedBuy.status, 409);

    // Bogus claim before numbers are called must fail
    const bogus = await apiJson(`/api/rooms/${createdRoomId}/claim`, {
      method: 'POST',
      token: playerToken,
      body: { ticket_id: ticket.id, prize_key: 'TOP_LINE' },
    });
    assert.equal(bogus.status, 400);
    const secondHouseEarly = await apiJson(`/api/rooms/${createdRoomId}/claim`, {
      method: 'POST',
      token: playerToken,
      body: { ticket_id: ticket.id, prize_key: 'SECOND_FULL_HOUSE' },
    });
    assert.equal(secondHouseEarly.status, 409);
    assert.match(secondHouseEarly.data.error, /1st Full House/);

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
    assert.equal(validClaim.data.claim.payout_amount, 21);
    assert.ok(validClaim.data.balances.winning_balance > 0);
    const repeatWinner = await apiJson(`/api/rooms/${createdRoomId}/claim`, {
      method: 'POST',
      token: playerToken,
      body: { ticket_id: ticket.id, prize_key: 'EARLY_FIVE' },
    });
    assert.equal(repeatWinner.status, 409);
    assert.match(repeatWinner.data.error, /already won/);
    const paidRoomReset = await apiJson(`/api/admin/rooms/${createdRoomId}/action`, {
      method: 'POST',
      token: adminToken,
      body: { action: 'RESET' },
    });
    assert.equal(paidRoomReset.status, 409);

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

  it('serializes simultaneous claims and records unclaimed amounts after the final window', async (t) => {
    const demo = await apiJson('/api/auth/login', {
      method: 'POST', body: { email: 'player@tambolawin.com', password: 'Player@123' },
    });
    assert.equal(demo.status, 200);
    const demoToken = demo.data.token;
    const created = await apiJson('/api/admin/rooms', {
      method: 'POST', token: adminToken, body: { title: 'Concurrent claims fixture', ticket_price: 40, max_tickets: 10, auto_draw: false },
    });
    assert.equal(created.status, 201);
    const roomId = created.data.room.id;
    t.after(async () => {
      await pool.query('UPDATE users SET deposit_balance = $1, winning_balance = $2 WHERE id = $3',
        [demo.data.user.deposit_balance, demo.data.user.winning_balance, demo.data.user.id]);
      await pool.query('DELETE FROM wallet_transactions WHERE room_id = $1', [roomId]);
      await pool.query('DELETE FROM contest_rooms WHERE id = $1', [roomId]);
    });
    const buy = (token, quantity) => apiJson(`/api/rooms/${roomId}/buy`, { method: 'POST', token, body: { quantity } });
    const action = (action) => apiJson(`/api/admin/rooms/${roomId}/action`, { method: 'POST', token: adminToken, body: { action } });
    const players = [playerToken, demoToken];
    const buys = await Promise.all([buy(playerToken, 2), buy(demoToken, 3)]);
    assert.deepEqual(buys.map((response) => response.status), [201, 201]);
    assert.equal((await action('START')).data.room.status, 'LIVE');
    assert.equal((await action('COMPLETE')).status, 409);
    const tickets = buys.map((purchase) => purchase.data.tickets[0]);
    const missing = Array.from({ length: 90 }, (_, i) => i + 1)
      .find((ball) => tickets.every((ticket) => !ticket.grid[0].includes(ball)));
    const called = Array.from({ length: 90 }, (_, i) => i + 1).filter((ball) => ball !== missing);
    await pool.query('UPDATE contest_rooms SET called_numbers = $2::jsonb WHERE id = $1', [roomId, JSON.stringify(called)]);
    const finalBall = await action('CALL_NEXT');
    assert.equal(finalBall.data.room.current_ball, missing);
    assert.equal(finalBall.data.room.status, 'LIVE');
    assert.ok(new Date(finalBall.data.room.claims_close_at).getTime() > Date.now());
    const claim = (index, prize_key) => apiJson(`/api/rooms/${roomId}/claim`, {
      method: 'POST', token: players[index], body: { ticket_id: tickets[index].id, prize_key },
    });
    const attempts = await Promise.all(players.map((_, index) => claim(index, 'TOP_LINE')));
    assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 409]);
    assert.equal(attempts.find((response) => response.status === 201).data.claim.payout_amount, 14);
    assert.equal((await action('CANCEL')).status, 409);
    await pool.query("UPDATE contest_rooms SET claims_close_at = NOW() - INTERVAL '1 second' WHERE id = $1", [roomId]);
    assert.equal((await claim(attempts.findIndex((response) => response.status === 409), 'EARLY_FIVE')).status, 409);
    assert.equal((await action('COMPLETE')).status, 200);
    const room = await apiJson(`/api/rooms/${roomId}`, { token: playerToken });
    assert.equal(room.data.room.prize_pool, 140);
    assert.equal(room.data.room.prizes_paid, 14);
    assert.equal(room.data.room.pending_prizes, 0);
    assert.equal(room.data.room.unclaimed_prizes, 126);
    const { rows } = await pool.query("SELECT prize_claim_id FROM wallet_transactions WHERE room_id = $1 AND txn_type = 'PRIZE_WIN'", [roomId]);
    assert.deepEqual(rows, [{ prize_claim_id: room.data.claims[0].id }]);
  });

  it('checks the 50% threshold at the deadline and refunds each undersold purchase exactly once', async (t) => {
    const demo = await apiJson('/api/auth/login', {
      method: 'POST', body: { email: 'player@tambolawin.com', password: 'Player@123' },
    });
    const { token, user } = demo.data;
    const ids = [];
    t.after(async () => {
      await pool.query('DELETE FROM wallet_transactions WHERE room_id = ANY($1::int[])', [ids]);
      await pool.query('DELETE FROM contest_rooms WHERE id = ANY($1::int[])', [ids]);
      await pool.query('UPDATE users SET deposit_balance = $1, winning_balance = $2 WHERE id = $3',
        [user.deposit_balance, user.winning_balance, user.id]);
    });
    const create = async (tier) => {
      const { data: { room } } = await apiJson('/api/admin/rooms', {
        method: 'POST', token: adminToken, body: { title: 'Deadline test', tier, ticket_price: 10, max_tickets: 10 },
      });
      ids.push(room.id);
      return room.id;
    };
    const buy = (id, token, quantity) => apiJson(`/api/rooms/${id}/buy`, { method: 'POST', token, body: { quantity } });
    const read = async (id) => (await apiJson(`/api/rooms/${id}`, { token })).data.room;
    const wallet = async (token) => (await apiJson('/api/wallet', { token })).data.balances;
    const low = await create('GOLD');
    const half = await create('DIAMOND');
    const empty = await create('MEGA_JACKPOT');
    assert.equal((await buy(half, token, 5)).status, 201);
    await pool.query('UPDATE users SET deposit_balance = 15 WHERE id = $1', [user.id]);
    const before = await Promise.all([wallet(token), wallet(playerToken)]);
    assert.equal((await buy(low, token, 2)).status, 201);
    assert.equal((await buy(low, token, 1)).status, 201);
    assert.equal((await buy(low, playerToken, 1)).status, 201);
    await Promise.all(ids.map(processScheduledStart));
    assert.equal((await read(low)).sales_open, true);
    assert.equal((await read(half)).status, 'UPCOMING');

    await pool.query("UPDATE contest_rooms SET starts_at = NOW() - INTERVAL '1 second' WHERE id = ANY($1::int[])", [ids]);
    await Promise.all([...ids, low, low].map(processScheduledStart));
    const cancelled = await read(low);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.refunded_amount, 40);
    assert.equal(cancelled.prize_pool, 0);
    assert.equal(cancelled.merchant_commission, 0);
    assert.deepEqual(cancelled.called_numbers, []);
    assert.equal((await buy(low, token, 1)).status, 409);
    assert.deepEqual(await Promise.all([wallet(token), wallet(playerToken)]), before);
    const refunds = await pool.query("SELECT id FROM wallet_transactions WHERE room_id = $1 AND txn_type = 'TICKET_REFUND'", [low]);
    assert.equal(refunds.rowCount, 3);
    assert.equal((await read(empty)).status, 'CANCELLED');
    const live = await read(half);
    assert.equal(live.status, 'LIVE');
    assert.ok(live.finalized_at);
    assert.equal(live.sales_open, false);
    assert.equal(live.prize_pool, 35);
  });

  it('refunds verified legacy purchases without a wallet split to the deposit balance', async (t) => {
    const { data: { room } } = await apiJson('/api/admin/rooms', {
      method: 'POST', token: adminToken, body: { title: 'Legacy refund', ticket_price: 10 },
    });
    const before = (await apiJson('/api/wallet', { token: playerToken })).data.balances;
    t.after(async () => {
      await pool.query('DELETE FROM wallet_transactions WHERE reference_code = $1', [room.room_code]);
      await pool.query('DELETE FROM contest_rooms WHERE id = $1', [room.id]);
    });
    const buy = await apiJson(`/api/rooms/${room.id}/buy`, { method: 'POST', token: playerToken, body: { quantity: 1 } });
    assert.equal(buy.status, 201);
    await pool.query(`UPDATE wallet_transactions SET room_id = NULL, winning_amount = NULL, deposit_amount = NULL,
      merchant_commission = NULL WHERE room_id = $1`, [room.id]);
    await pool.query(`UPDATE contest_rooms SET dynamic_prizes = FALSE, total_collection = 0, merchant_commission = 0,
      starts_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [room.id]);
    for (const action of ['CALL_NEXT', 'START', 'RESET']) {
      const res = await apiJson(`/api/admin/rooms/${room.id}/action`, { method: 'POST', token: adminToken, body: { action } });
      assert.equal(res.status, 409);
    }
    await processScheduledStart(room.id);
    const result = await apiJson(`/api/rooms/${room.id}`, { token: playerToken });
    assert.equal(result.data.room.status, 'CANCELLED');
    assert.equal(result.data.room.refunded_amount, 10);
    assert.deepEqual((await apiJson('/api/wallet', { token: playerToken })).data.balances, before);
  });

  it('refunds both wallet balances once and excludes failed or repeated purchases from room totals', async (t) => {
    const demo = await apiJson('/api/auth/login', {
      method: 'POST', body: { email: 'player@tambolawin.com', password: 'Player@123' },
    });
    assert.equal(demo.status, 200);
    const { token, user } = demo.data;
    const ticketPrice = user.deposit_balance + 10;
    const room = await apiJson('/api/admin/rooms', {
      method: 'POST', token: adminToken, body: { title: 'Cancellation fixture', ticket_price: ticketPrice },
    });
    assert.equal(room.status, 201);
    const roomId = room.data.room.id;
    t.after(async () => {
      await pool.query('DELETE FROM wallet_transactions WHERE room_id = $1', [roomId]);
      await pool.query('DELETE FROM contest_rooms WHERE id = $1', [roomId]);
      await pool.query('UPDATE users SET deposit_balance = $1, winning_balance = $2 WHERE id = $3',
        [user.deposit_balance, user.winning_balance, user.id]);
    });
    const buy = (quantity, request_id) => apiJson(`/api/rooms/${roomId}/buy`, {
      method: 'POST', token, body: { quantity, request_id },
    });
    assert.equal((await buy(6)).status, 400);
    const key = randomUUID();
    const purchases = await Promise.all([buy(1, key), buy(1, key)]);
    assert.deepEqual(purchases.map((response) => response.status).sort(), [200, 201]);
    assert.equal(purchases[0].data.tickets[0].id, purchases[1].data.tickets[0].id);
    assert.equal(purchases[0].data.room.total_collection, ticketPrice);
    assert.equal(purchases[0].data.balances.deposit_balance, 0);
    assert.equal(purchases[0].data.balances.winning_balance, user.winning_balance - 10);

    const cancel = (token) => apiJson(`/api/admin/rooms/${roomId}/action`, {
      method: 'POST', token, body: { action: 'CANCEL' },
    });
    assert.equal((await cancel(token)).status, 403);
    const cancelled = await Promise.all([cancel(adminToken), cancel(adminToken)]);
    assert.deepEqual(cancelled.map((response) => response.status), [200, 200]);
    const detail = await apiJson(`/api/rooms/${roomId}`, { token });
    assert.equal(detail.data.room.status, 'CANCELLED');
    assert.equal(detail.data.room.merchant_commission, 0);
    assert.equal(detail.data.room.prize_pool, 0);
    assert.equal(detail.data.room.refunded_amount, ticketPrice);
    const wallet = await apiJson('/api/wallet', { token });
    assert.deepEqual(wallet.data.balances, { deposit_balance: user.deposit_balance, winning_balance: user.winning_balance });
    const history = await apiJson('/api/admin/room-transactions', { token: adminToken });
    const roomHistory = history.data.transactions.filter((txn) => txn.room_code === detail.data.room.room_code);
    assert.deepEqual(roomHistory.map((txn) => txn.txn_type), ['TICKET_REFUND', 'TICKET_BUY']);
    assert.equal(roomHistory[0].merchant_commission, roomHistory[1].merchant_commission);
    assert.equal((await apiJson(`/api/admin/rooms/${roomId}`, { method: 'DELETE', token: adminToken })).status, 409);
  });

  it('keeps contest finance read-only and filters before paging across IST midnight', async (t) => {
    const auth = { token: adminToken };
    const from = '2001-02-28T18:30:00.000Z';
    const to = '2001-03-01T18:30:00.000Z';
    const range = '?' + new URLSearchParams({ from, to });
    const rooms = '/api/admin/contest-finance';
    const history = '/api/admin/room-transactions';
    for (const path of [rooms, history]) {
      assert.equal((await apiJson(path, { token: playerToken })).status, 403);
      assert.equal((await apiJson(path + '?from=' + from, auth)).status, 400);
      assert.equal((await apiJson(path + '?from=' + to + '&to=' + from, auth)).status, 400);
      assert.equal((await apiJson(path + '?from=2001-02-29T00:00:00.000Z&to=' + to, auth)).status, 400);
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        assert.equal((await apiJson(path, { ...auth, method, body: { amount: 1 } })).status, 405);
      }
    }
    const allRooms = await apiJson(rooms, auth);
    assert.ok(allRooms.data.rooms.some((room) => room.id === createdRoomId));
    assert.deepEqual((await apiJson(rooms + range, auth)).data.rooms, []);
    const reference = randomUUID();
    t.after(() => pool.query('DELETE FROM wallet_transactions WHERE user_id = $1 AND reference_code = $2', [createdUserId, reference]));
    await pool.query(
      `INSERT INTO wallet_transactions (user_id, txn_type, amount, status, reference_code, created_at)
       SELECT $1, 'TICKET_BUY', 10, 'COMPLETED', $2,
              CASE WHEN n = 0 THEN $3::timestamptz - INTERVAL '1 millisecond'
                   WHEN n = 52 THEN $4::timestamptz
                   WHEN n = 51 THEN $4::timestamptz - INTERVAL '1 millisecond'
                   ELSE $3::timestamptz END
       FROM generate_series(0, 52) n`, [createdUserId, reference, from, to]
    );
    const first = (await apiJson(history + range, auth)).data;
    assert.equal(first.transactions.length, 50);
    assert.equal(first.transactions[0].created_at, '2001-03-01T18:29:59.999Z');
    const last = (await apiJson(history + range + '&before=' + first.next_before, auth)).data;
    assert.deepEqual(last.transactions.map((entry) => entry.created_at), [from]);
    assert.equal(last.next_before, null);
  });

  it('enforces UPI eligibility and saves the confirmed USDT payout', async (t) => {
    const feeBefore = process.env.USDT_WITHDRAWAL_FEE;
    t.after(() => {
      if (feeBefore === undefined) delete process.env.USDT_WITHDRAWAL_FEE;
      else process.env.USDT_WITHDRAWAL_FEE = feeBefore;
    });
    process.env.USDT_WITHDRAWAL_FEE = '1.25';

    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, options) => {
      if (url !== 'https://api.coindcx.com/exchange/ticker') return originalFetch(url, options);
      return Promise.resolve(Response.json([{
        market: 'USDTINR',
        last_price: '100.0000',
        timestamp: Math.floor(Date.now() / 1000),
      }]));
    });

    const legacy = await pool.query(
      `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, destination)
       VALUES ($1, 'WITHDRAWAL', 'UPI', 500, 'test@upi') RETURNING id`,
      [createdUserId]
    );
    await pool.query('UPDATE users SET winning_balance = 49500 WHERE id = $1', [createdUserId]);

    const withdraw = (rail, amount, quote_token) => apiJson('/api/wallet/withdraw', {
      method: 'POST',
      token: playerToken,
      body: {
        rail,
        amount,
        quote_token,
        destination: rail === 'USDT_BEP20' ? '0x1234567890123456789012345678901234567890' : 'test@upi',
      },
    });
    const decide = (id, decision = 'APPROVE') => apiJson(`/api/admin/transactions/${id}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision },
    });

    const recentWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(recentWallet.data.upi_withdrawal.eligible, false);
    assert.ok(recentWallet.data.upi_withdrawal.remaining_ms > 0);

    const tooHigh = await withdraw('UPI', 10000.01);
    assert.equal(tooHigh.status, 400);
    assert.equal(tooHigh.data.error,
      'UPI withdrawals are limited to ₹10,000. For amounts exceeding ₹10,000, please select USDT as your withdrawal method.');
    assert.equal((await withdraw('BANK', 10000.01)).status, 400);
    const waiting = await withdraw('UPI', 10000);
    assert.equal(waiting.status, 403);
    assert.ok(waiting.data.upi_eligibility.remaining_ms > 0);
    assert.equal((await decide(legacy.rows[0].id)).status, 403);

    const usdtAmount = 12500.50;
    assert.equal((await withdraw('USDT_BEP20', usdtAmount)).status, 409);
    const quoteRes = await apiJson('/api/wallet/withdraw/quote', {
      method: 'POST',
      token: playerToken,
      body: { amount: usdtAmount },
    });
    assert.equal(quoteRes.status, 200);
    const { quote } = quoteRes.data;
    assert.equal(quote.inr_per_usdt, 100);
    assert.equal(quote.gross_usdt, '125.005000');
    assert.equal(quote.fee_usdt, '1.250000');
    assert.equal(quote.net_usdt, '123.755000');
    assert.equal((await withdraw('USDT_BEP20', usdtAmount + 1, quote.token)).status, 409);

    const [payout, retry] = await Promise.all([
      withdraw('USDT_BEP20', usdtAmount, quote.token),
      withdraw('USDT_BEP20', usdtAmount, quote.token),
    ]);
    const submitted = payout.status === 201 ? payout : retry;
    assert.deepEqual([payout.status, retry.status].sort(), [201, 409]);
    assert.equal(submitted.data.balances.winning_balance, 36999.50);
    assert.equal(submitted.data.transaction.usdt_quote.net_usdt, quote.net_usdt);
    assert.equal(submitted.data.transaction.usdt_quote.token, undefined);
    const finance = await apiJson('/api/admin/finance', { token: adminToken });
    const payoutInQueue = finance.data.transactions.find((txn) => txn.id === submitted.data.transaction.id);
    assert.equal(payoutInQueue.usdt_quote.net_usdt, quote.net_usdt);

    await pool.query("UPDATE users SET created_at = NOW() - INTERVAL '24 hours' WHERE id = $1", [
      createdUserId,
    ]);
    const eligibleWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(eligibleWallet.data.upi_withdrawal.eligible, true);
    assert.equal(eligibleWallet.data.upi_withdrawal.remaining_ms, 0);
    const upi = await withdraw('UPI', 10000);
    assert.equal(upi.status, 201);
    assert.equal(upi.data.balances.winning_balance, 26999.50);
    const upiId = upi.data.transaction.id;
    assert.equal((await decide(upiId, 'MARK_PAID')).status, 409);
    assert.equal((await decide(upiId)).status, 200);
    const paid = await decide(upiId, 'MARK_PAID');
    assert.equal(paid.status, 200);
    assert.equal(paid.data.transaction.status, 'COMPLETED');
    assert.equal((await decide(upiId, 'MARK_PAID')).status, 409);
    const paidWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(paidWallet.data.balances.winning_balance, 26999.50);
  });

  it('lets admins update and select UPI and USDT deposit details independently', async (t) => {
    const config = await pool.query("SELECT value FROM site_settings WHERE key = 'payment_config'");
    const testMerchantIds = [];
    t.after(async () => {
      if (config.rowCount) {
        await pool.query("UPDATE site_settings SET value = $1 WHERE key = 'payment_config'", [config.rows[0].value]);
      } else {
        await pool.query("DELETE FROM site_settings WHERE key = 'payment_config'");
      }
      await pool.query('DELETE FROM payment_merchants WHERE id = ANY($1::int[])', [testMerchantIds]);
    });
    for (const [index, provider] of ['Direct UPI', 'PhonePe Business'].entries()) {
      const merchant = await apiJson('/api/admin/merchants', {
        method: 'POST',
        token: adminToken,
        body: { provider, merchant_name: `Test Gateway ${index}`, upi_or_address: `test${index}@upi`, api_key: 'fixture-9876' },
      });
      assert.equal(merchant.status, 201);
      testMerchantIds.push(merchant.data.merchant.id);
    }
    const originalWallet = await apiJson('/api/wallet', { token: playerToken });
    const select = (body) => apiJson('/api/admin/merchants/selection', {
      method: 'POST',
      token: adminToken,
      body,
    });

    const selected = await select({ merchant_id: testMerchantIds[0] });
    assert.equal(selected.status, 200);
    const wallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(wallet.data.active_upi_merchant.id, testMerchantIds[0]);
    const updatePath = `/api/admin/merchants/${testMerchantIds[0]}`;
    const edit = (path, body, token = adminToken) => apiJson(path, { method: 'PATCH', body, token });
    assert.equal((await edit(updatePath, { upi_or_address: 'updated@upi' }, playerToken)).status, 403);
    assert.equal((await edit(updatePath, { upi_or_address: 'invalid address' })).status, 400);

    const changedUpi = await edit(updatePath, { upi_or_address: 'updated@upi' });
    assert.equal(changedUpi.status, 200);
    assert.equal(changedUpi.data.merchant.merchant_name, 'Test Gateway 0');
    assert.equal(changedUpi.data.merchant.api_key_masked, '••••9876');
    const updatedWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(updatedWallet.data.active_upi_merchant.upi_or_address, 'updated@upi');
    assert.equal(updatedWallet.data.active_usdt_address, originalWallet.data.active_usdt_address);

    const rotated = await select({});
    assert.equal(rotated.data.merchant.id, testMerchantIds[1]);
    const rotatedWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(rotatedWallet.data.active_upi_merchant.id, testMerchantIds[1]);
    assert.equal(rotatedWallet.data.active_usdt_address, originalWallet.data.active_usdt_address);

    const usdt = await apiJson('/api/admin/merchants', {
      method: 'POST',
      token: adminToken,
      body: { provider: 'USDT_BEP20', merchant_name: 'Test BEP20 Gateway', upi_or_address: `0x${'1'.repeat(40)}` },
    });
    assert.equal(usdt.status, 201);
    const usdtId = usdt.data.merchant.id;
    testMerchantIds.push(usdtId);
    assert.equal((await select({ merchant_id: usdtId })).status, 200);

    const usdtPath = `/api/admin/merchants/${usdtId}`;
    assert.equal((await edit(usdtPath, { upi_or_address: 'invalid@upi' })).status, 400);
    const newUsdtAddress = `0x${'2'.repeat(40)}`;
    assert.equal((await edit(usdtPath, { upi_or_address: newUsdtAddress })).status, 200);
    const usdtWallet = await apiJson('/api/wallet', { token: playerToken });
    assert.equal(usdtWallet.data.active_usdt_address, newUsdtAddress);
    assert.equal(usdtWallet.data.active_upi_merchant.id, testMerchantIds[1]);
  });

  it('signs in directly when an admin account has a legacy authenticator setting', async () => {
    await pool.query('UPDATE admin_users SET totp_secret = $1 WHERE id = $2', ['legacy-fixture', testAdmin.id]);
    const login = await apiJson('/api/admin/login', {
      method: 'POST',
      body: { username: testAdmin.username, password: testAdminPassword },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    const overview = await apiJson('/api/admin/overview', { token: login.data.token });
    assert.equal(overview.status, 200);
  });
});
