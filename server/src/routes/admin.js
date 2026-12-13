import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool, withTransaction } from '../db/pool.js';
import { requireAdminAuth } from '../middleware/auth.js';
import { signToken, verifyPassword } from '../utils/crypto.js';
import { buildPrizesConfig, minimumTicketsToStart, TIER_DEFAULTS } from '../utils/tambola.js';
import { broadcastRoomEvent, callNextBallForRoom } from '../services/drawEngine.js';
import { createContestRoom, getRoomAutomation, setRoomAutomation } from '../services/contestRooms.js';
import { cancelRoom, roomFinanceSummary, toPaise } from '../services/roomFinance.js';
import { getActiveMerchants, isUsdtMerchant, validateMerchantDetails } from '../services/paymentMerchants.js';
import { getUpiEligibility, getWithdrawalMethodError, UPI_WAIT_MESSAGE } from '../services/withdrawals.js';

const router = express.Router();
const limitAdminLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: { error: 'Too many admin sign-in attempts. Try again later.' },
});

/**
 * POST /api/admin/login
 * Authenticate admin using username and password.
 */
router.post('/login', limitAdminLogin, async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const { rows: [admin] } = await pool.query('SELECT id, username, password_hash FROM admin_users WHERE username = $1', [
      String(username).trim(),
    ]);
    if (!admin || !verifyPassword(String(password), admin.password_hash)) {
      return res.status(401).json({ error: 'Invalid admin credentials.' });
    }

    const token = signToken({ role: 'admin', adminId: admin.id }, '12h');
    return res.json({
      token,
      admin: { id: admin.id, username: admin.username },
    });
  } catch (err) {
    console.error('Admin login error:', err);
    return res.status(500).json({ error: 'Admin login failed.' });
  }
});

router.use(requireAdminAuth);

/**
 * GET /api/admin/overview
 */
router.get('/overview', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      WITH room_payouts AS (
        SELECT room_id, SUM(payout_amount) AS paid FROM prize_claims GROUP BY room_id
      ), finance AS (
        SELECT COALESCE(SUM(total_collection), 0)::float8 AS total_ticket_collection,
               COALESCE(SUM(merchant_commission), 0)::float8 AS total_merchant_commission,
               COALESCE(SUM(prize_pool), 0)::float8 AS total_prize_pool,
               COALESCE(SUM(refunded_amount), 0)::float8 AS total_ticket_refunds,
               COALESCE(SUM(paid), 0)::float8 AS total_prizes_distributed,
               COALESCE(SUM(prize_pool - COALESCE(paid, 0)) FILTER (WHERE status IN ('UPCOMING', 'LIVE', 'PAUSED')), 0)::float8 AS total_pending_prizes,
               COALESCE(SUM(prize_pool - COALESCE(paid, 0)) FILTER (WHERE status = 'COMPLETED'), 0)::float8 AS total_unclaimed_prizes
        FROM contest_rooms LEFT JOIN room_payouts ON room_id = id WHERE dynamic_prizes
      )
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM contest_rooms WHERE status = 'LIVE') AS live_rooms,
        (SELECT COALESCE(SUM(tickets_sold), 0)::int FROM contest_rooms) AS total_tickets_sold,
        (SELECT COALESCE(SUM(payout_amount), 0)::numeric FROM prize_claims) AS total_prize_payouts,
        (SELECT COUNT(*)::int FROM wallet_transactions WHERE txn_type = 'DEPOSIT' AND status = 'PENDING') AS pending_deposits,
        (SELECT COUNT(*)::int FROM wallet_transactions WHERE txn_type = 'WITHDRAWAL' AND status = 'PENDING') AS pending_withdrawals,
        (SELECT COUNT(*)::int FROM support_tickets WHERE status != 'RESOLVED') AS open_support_tickets,
        finance.* FROM finance
    `);
    return res.json({
      stats: {
        ...rows[0],
        total_prize_payouts: Number(rows[0].total_prize_payouts || 0),
      },
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    return res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

/**
 * GET /api/admin/rooms
 */
router.get('/rooms', async (_req, res) => {
  try {
    const [{ rows }, automation] = await Promise.all([
      pool.query(`
        SELECT r.*,
               claims_count, prizes_paid
        FROM contest_rooms r
        CROSS JOIN LATERAL (
          SELECT COUNT(*)::int AS claims_count, COALESCE(SUM(payout_amount), 0) AS prizes_paid
          FROM prize_claims WHERE room_id = r.id
        ) AS claims
        ORDER BY r.created_at DESC
      `),
      getRoomAutomation(),
    ]);
    return res.json({
      automation,
      rooms: rows.map((r) => ({
        ...r,
        ticket_price: Number(r.ticket_price),
        ...roomFinanceSummary(r),
      })),
    });
  } catch (err) {
    console.error('Admin rooms error:', err);
    return res.status(500).json({ error: 'Failed to load rooms.' });
  }
});

// Older clients send whole minutes. An omitted delay leaves an existing schedule unchanged.
function startDelaySeconds({ starts_in_seconds, starts_in_mins }) {
  if (starts_in_seconds === undefined && starts_in_mins === undefined) return undefined;
  const inMinutes = starts_in_seconds === undefined;
  const value = inMinutes ? starts_in_mins : starts_in_seconds;
  const amount = typeof value === 'string' ? Number(value) : value;
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  const seconds = amount * (inMinutes ? 60 : 1);
  return Date.now() + seconds * 1000 < Date.UTC(10000, 0, 1) ? seconds : null;
}

/**
 * POST /api/admin/rooms
 */
router.post('/rooms', async (req, res) => {
  try {
    const {
      title,
      tier = 'SILVER',
      max_tickets = 600,
      ticket_price,
      draw_interval_sec = 6,
      auto_draw = true,
    } = req.body || {};

    const cleanTier = String(tier).toUpperCase();
    const tierCfg = TIER_DEFAULTS[cleanTier];
    if (!tierCfg) {
      return res.status(400).json({ error: 'Invalid room tier.' });
    }
    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 3) {
      return res.status(400).json({ error: 'Room title is required (min 3 chars).' });
    }

    const price = ticket_price === undefined ? tierCfg.defaultPrice : Number(ticket_price);
    const maxTickets = Number(max_tickets);
    const delay = startDelaySeconds(req.body || {});
    const interval = Number(draw_interval_sec);
    if (!Number.isFinite(price) || price <= 0 || price > 999_999_999.99 || toPaise(price) / 100 !== price) {
      return res.status(400).json({ error: 'Set a positive ticket price with up to two decimal places.' });
    }
    if (!Number.isInteger(maxTickets) || maxTickets < 10 || maxTickets > 600) {
      return res.status(400).json({ error: 'Set a ticket capacity between 10 and 600.' });
    }
    if (delay === null) {
      return res.status(400).json({ error: 'Enter a valid start delay of at least 1 second.' });
    }
    if (!Number.isInteger(interval) || interval < 2 || interval > 2_147_483_647) {
      return res.status(400).json({ error: 'Enter a valid ball interval of at least 2 whole seconds.' });
    }
    const room = await createContestRoom(pool, {
      title: cleanTitle,
      tier: cleanTier,
      ticket_price: price,
      max_tickets: maxTickets,
      starts_in_seconds: delay ?? 300,
      draw_interval_sec: interval,
      auto_draw: Boolean(auto_draw),
    });
    return res.status(201).json({ room });
  } catch (err) {
    console.error('Create room error:', err);
    return res.status(500).json({ error: 'Failed to create room.' });
  }
});

/**
 * PUT /api/admin/rooms/automation
 */
router.put('/rooms/automation', async (req, res) => {
  try {
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Send an enabled setting of true or false.' });
    }
    return res.json(await setRoomAutomation(req.body.enabled));
  } catch (err) {
    console.error('Room automation error:', err);
    return res.status(500).json({ error: 'Failed to update automatic rooms.' });
  }
});

/**
 * PATCH /api/admin/rooms/:id
 */
router.patch('/rooms/:id', async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const { title, max_tickets } = req.body || {};
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const capacity = max_tickets === undefined ? null : Number(max_tickets);
    const delay = startDelaySeconds(req.body || {});
    if (!Number.isSafeInteger(roomId) || roomId <= 0) {
      return res.status(400).json({ error: 'Invalid room ID.' });
    }
    if (title === undefined && capacity === null && delay === undefined) {
      return res.status(400).json({ error: 'Enter a title, capacity, or start delay.' });
    }
    if (title !== undefined && cleanTitle.length < 3) {
      return res.status(400).json({ error: 'Enter a room title of at least three characters.' });
    }
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 10 || capacity > 600)) {
      return res.status(400).json({ error: 'Set a ticket capacity between 10 and 600.' });
    }
    if (delay === null) {
      return res.status(400).json({ error: 'Enter a valid start delay of at least 1 second.' });
    }

    const result = await withTransaction(async (client) => {
      const { rows: [room] } = await client.query('SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE', [roomId]);
      if (!room) return { error: 'Room not found.', status: 404 };
      if (capacity !== null && (['COMPLETED', 'CANCELLED'].includes(room.status) || capacity < room.tickets_sold)) {
        return { error: 'Capacity must cover all tickets sold and the contest must still be open.', status: 409 };
      }
      if (capacity !== null && room.status === 'UPCOMING' && room.starts_at.getTime() <= Date.now()) {
        return { error: 'The scheduled start time has passed.', status: 409 };
      }
      if (delay !== undefined && (room.status !== 'UPCOMING' || room.starts_at.getTime() <= Date.now())) {
        return { error: 'Start time can only be changed before the contest begins.', status: 409 };
      }
      const canReprice = !room.dynamic_prizes && capacity !== null && room.status === 'UPCOMING' && room.tickets_sold === 0;
      const prizes = canReprice
        ? buildPrizesConfig(Number(room.ticket_price), capacity, { singlePrizePerPlayer: room.single_prize_per_player })
        : null;
      const prizePool = prizes?.reduce((sum, prize) => sum + prize.payout_per_winner * prize.max_winners, 0);
      const { rows: [updated] } = await client.query(
        `UPDATE contest_rooms
         SET title = COALESCE($2, title),
             max_tickets = COALESCE($3, max_tickets),
             starts_at = COALESCE(clock_timestamp() + $4::bigint * INTERVAL '1 second', starts_at),
             prizes_config = COALESCE($5::jsonb, prizes_config),
             prize_pool = COALESCE($6, prize_pool)
         WHERE id = $1
         RETURNING *`,
        [roomId, cleanTitle || null, capacity, delay, prizes ? JSON.stringify(prizes) : null, prizePool ?? null]
      );
      updated.min_tickets_to_start = minimumTicketsToStart(updated.max_tickets);
      return { room: updated, prizesChanged: Boolean(prizes) };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    const { title: nextTitle, max_tickets: nextCapacity, min_tickets_to_start, starts_at, prize_pool, prizes_config } = result.room;
    const updates = { title: nextTitle, max_tickets: nextCapacity, min_tickets_to_start, starts_at, prize_pool: Number(prize_pool) };
    if (result.prizesChanged) {
      updates.prizes_config = prizes_config.map((prize) => ({ ...prize, claimed_count: 0 }));
    }
    broadcastRoomEvent(roomId, 'room_config', updates);
    return res.json({ room: result.room });
  } catch (err) {
    console.error('Update room error:', err);
    return res.status(500).json({ error: 'Failed to update the contest.' });
  }
});

/**
 * POST /api/admin/rooms/:id/action
 */
router.post('/rooms/:id/action', async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const action = String(req.body?.action || '').toUpperCase();
    if (!Number.isInteger(roomId) || roomId < 1 || roomId > 2_147_483_647) {
      return res.status(400).json({ error: 'Invalid room ID.' });
    }

    if (action === 'CALL_NEXT') {
      const updated = await callNextBallForRoom(roomId, true);
      if (!updated) return res.status(404).json({ error: 'Room not found.' });
      return res.json({ room: updated });
    }

    if (!['START', 'RESUME', 'PAUSE', 'COMPLETE', 'CANCEL', 'RESET'].includes(action)) {
      return res.status(400).json({ error: 'Unsupported room action.' });
    }
    const result = await withTransaction(async (client) => {
      const { rows: [room] } = await client.query('SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE', [roomId]);
      if (!room) return { status: 404, error: 'Room not found.' };
      if ((action === 'CANCEL' && room.status === 'CANCELLED') || (action === 'COMPLETE' && room.status === 'COMPLETED')) return { room };
      if (['COMPLETED', 'CANCELLED'].includes(room.status)) return { status: 409, error: 'This contest is already closed.' };

      if (action === 'RESET') return { status: 409, error: 'Create a new room to run another draw.' };
      if (action === 'CANCEL') return { room: await cancelRoom(client, room) };

      if (action === 'COMPLETE' && room.status === 'UPCOMING') return { status: 409, error: 'The draw has not started yet.' };
      if (action === 'COMPLETE' && room.dynamic_prizes && (!room.claims_close_at || room.claims_close_at.getTime() > Date.now())) {
        return { status: 409, error: 'The draw and its final claim window must finish before closing the room.' };
      }
      if (action === 'PAUSE' && room.status !== 'LIVE') return { status: 409, error: 'Only a live room can be paused.' };
      if (action === 'RESUME' && room.status !== 'PAUSED') return { status: 409, error: 'Only a paused room can be resumed.' };
      if (action === 'START') {
        if (room.status !== 'UPCOMING') return { status: 409, error: 'Only an upcoming contest can be started.' };
        const minimum = minimumTicketsToStart(room.max_tickets);
        if (room.tickets_sold < minimum) {
          return { status: 409, error: `Sell at least ${minimum} tickets (50% of capacity) before starting the draw.` };
        }
      }
      const nextStatus = action === 'PAUSE' ? 'PAUSED' : action === 'COMPLETE' ? 'COMPLETED' : 'LIVE';
      const { rows: [updated] } = await client.query(
        `UPDATE contest_rooms SET status = $1,
           finalized_at = CASE WHEN dynamic_prizes AND $1 = 'LIVE' THEN COALESCE(finalized_at, clock_timestamp()) ELSE finalized_at END
         WHERE id = $2 RETURNING *`, [nextStatus, roomId]
      );
      return { room: updated };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    const room = result.room;
    broadcastRoomEvent(roomId, 'room_status', {
      roomId, status: room.status, current_ball: room.current_ball, called_numbers: room.called_numbers,
      finalized_at: room.finalized_at, claims_close_at: room.claims_close_at,
    });
    return res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Room action error:', err);
    return res.status(500).json({ error: 'Failed to run room action.' });
  }
});

/**
 * DELETE /api/admin/rooms/:id
 */
router.delete('/rooms/:id', async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const result = await withTransaction(async (client) => {
      const { rows: [room] } = await client.query('SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE', [roomId]);
      if (!room) return 404;
      const { rowCount } = await client.query(
        'SELECT 1 FROM tickets WHERE room_id = $1 UNION ALL SELECT 1 FROM wallet_transactions WHERE room_id = $1 LIMIT 1', [roomId]
      );
      if (rowCount || room.tickets_sold > 0) return 409;
      await client.query('DELETE FROM contest_rooms WHERE id = $1', [roomId]);
      return 200;
    });
    if (result === 404) return res.status(404).json({ error: 'Room not found.' });
    if (result === 409) return res.status(409).json({ error: 'Rooms with sales or tickets must be kept for the audit history.' });
    return res.json({ deleted: true });
  } catch (err) {
    console.error('Delete room error:', err);
    return res.status(500).json({ error: 'Failed to delete room.' });
  }
});

/**
 * GET /api/admin/users
 */
router.get('/users', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.full_name, u.email, u.country_code, u.mobile, u.referral_code,
             u.deposit_balance, u.winning_balance, u.preferred_currency, u.status, u.created_at,
             (SELECT COUNT(*)::int FROM tickets t WHERE t.user_id = u.id) AS tickets_count,
             (SELECT COUNT(*)::int FROM users r WHERE r.referred_by_user_id = u.id) AS referrals_count
      FROM users u
      ORDER BY u.created_at DESC
    `);
    return res.json({
      users: rows.map((u) => ({
        ...u,
        deposit_balance: Number(u.deposit_balance),
        winning_balance: Number(u.winning_balance),
      })),
    });
  } catch (err) {
    console.error('Admin users error:', err);
    return res.status(500).json({ error: 'Failed to load users.' });
  }
});

/**
 * PATCH /api/admin/users/:id/status
 */
router.patch('/users/:id/status', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const status = String(req.body?.status || '').toUpperCase();
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid user status.' });
    }
    const { rows } = await pool.query(
      'UPDATE users SET status = $1 WHERE id = $2 RETURNING id, status',
      [status, userId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    return res.json({ user: rows[0] });
  } catch (err) {
    console.error('Update user status error:', err);
    return res.status(500).json({ error: 'Failed to update status.' });
  }
});

/**
 * POST /api/admin/users/:id/adjust-wallet
 */
router.post('/users/:id/adjust-wallet', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const bucket = String(req.body?.bucket || 'DEPOSIT').toUpperCase();
    const amount = Number(req.body?.amount);
    const note = String(req.body?.note || 'Admin wallet adjustment').trim();

    if (!['DEPOSIT', 'WINNING'].includes(bucket)) {
      return res.status(400).json({ error: 'Bucket must be DEPOSIT or WINNING.' });
    }
    if (!Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ error: 'Non-zero numeric amount required.' });
    }

    const col = bucket === 'WINNING' ? 'winning_balance' : 'deposit_balance';

    const updated = await withTransaction(async (client) => {
      const userRes = await client.query(`SELECT ${col} FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      if (userRes.rows.length === 0) {
        const err = new Error('User not found.');
        err.status = 404;
        throw err;
      }
      const nextBal = Number(userRes.rows[0][col]) + amount;
      if (nextBal < 0) {
        const err = new Error('Resulting balance cannot be negative.');
        err.status = 400;
        throw err;
      }
      const updRes = await client.query(
        `UPDATE users SET ${col} = $1 WHERE id = $2 RETURNING id, deposit_balance, winning_balance`,
        [nextBal, userId]
      );
      await client.query(
        `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, status, admin_note)
         VALUES ($1, 'ADMIN_ADJUST', 'INTERNAL', $2, $3, 'COMPLETED', $4)`,
        [userId, Math.abs(amount), bucket, `${amount > 0 ? '+' : '-'}${Math.abs(amount)} ${note}`]
      );
      return updRes.rows[0];
    });

    return res.json({
      user: {
        id: updated.id,
        deposit_balance: Number(updated.deposit_balance),
        winning_balance: Number(updated.winning_balance),
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Adjust wallet error:', err);
    return res.status(500).json({ error: 'Failed to adjust wallet.' });
  }
});

/**
 * GET /api/admin/finance
 */
router.get('/finance', async (_req, res) => {
  try {
    const [merchantsRes, txnsRes, configRes] = await Promise.all([
      pool.query('SELECT * FROM payment_merchants ORDER BY id ASC'),
      pool.query(`
        SELECT wt.*, u.full_name, u.email
        FROM wallet_transactions wt
        JOIN users u ON u.id = wt.user_id
        ORDER BY wt.created_at DESC
        LIMIT 80
      `),
      pool.query("SELECT value FROM site_settings WHERE key = 'payment_config'"),
    ]);
    const { upi, usdt } = getActiveMerchants(merchantsRes.rows, configRes.rows[0]?.value || {});
    return res.json({
      merchants: merchantsRes.rows,
      selected_merchants: { upi: upi?.id ?? null, usdt: usdt?.id ?? null },
      transactions: txnsRes.rows.map((t) => ({ ...t, amount: Number(t.amount) })),
    });
  } catch (err) {
    console.error('Admin finance error:', err);
    return res.status(500).json({ error: 'Failed to load finance data.' });
  }
});

// Both reports take the same half-open UTC interval. The UI selects periods in IST.
function financePeriod(req, res, next) {
  const { from, to } = req.query;
  if (from === undefined && to === undefined) {
    res.locals.period = [null, null];
    return next();
  }
  const valid = (value) => typeof value === 'string' && /^[1-9]\d{3}-/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  if (!valid(from) || !valid(to) || from >= to) {
    return res.status(400).json({ error: 'Invalid report period.' });
  }
  res.locals.period = [from, to];
  return next();
}

router.get('/contest-finance', financePeriod, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.id, r.title, r.room_code, r.status, r.starts_at, r.total_collection,
              r.merchant_commission, r.prize_pool, r.refunded_amount,
              COALESCE((SELECT SUM(payout_amount) FROM prize_claims WHERE room_id = r.id), 0) AS prizes_paid
       FROM contest_rooms r WHERE r.dynamic_prizes
         AND ($1::timestamptz IS NULL OR (r.starts_at >= $1 AND r.starts_at < $2::timestamptz))
       ORDER BY r.starts_at DESC, r.id DESC`, res.locals.period
    );
    return res.json({ rooms: rows });
  } catch (err) {
    console.error('Contest finance error:', err);
    return res.status(500).json({ error: 'Failed to load contest finance.' });
  }
});

router.get('/room-transactions', financePeriod, async (req, res) => {
  const before = req.query.before === undefined ? null : Number(req.query.before);
  if (before !== null && (!Number.isInteger(before) || before <= 0 || before > 2_147_483_647)) {
    return res.status(400).json({ error: 'Invalid transaction cursor.' });
  }
  try {
    const { rows } = await pool.query(
      `SELECT wt.id, wt.txn_type, wt.amount::float8, wt.merchant_commission::float8,
              wt.created_at, wt.reference_code, r.room_code, u.full_name
       FROM wallet_transactions wt
       JOIN users u ON u.id = wt.user_id
       LEFT JOIN contest_rooms r ON r.id = wt.room_id
       WHERE wt.txn_type IN ('TICKET_BUY', 'TICKET_REFUND', 'PRIZE_WIN')
         AND ($1::integer IS NULL OR wt.id < $1)
         AND ($2::timestamptz IS NULL OR (wt.created_at >= $2 AND wt.created_at < $3::timestamptz))
       ORDER BY wt.id DESC LIMIT 51`, [before, ...res.locals.period]
    );
    return res.json({ transactions: rows.slice(0, 50), next_before: rows.length > 50 ? rows[49].id : null });
  } catch (err) {
    console.error('Room transaction history error:', err);
    return res.status(500).json({ error: 'Failed to load room transactions.' });
  }
});

router.all(['/contest-finance', '/room-transactions'], (_req, res) => {
  return res.set('Allow', 'GET, HEAD').status(405).json({ error: 'Contest finance is read-only.' });
});

/**
 * POST /api/admin/merchants
 */
router.post('/merchants', async (req, res) => {
  try {
    const { merchant, error } = validateMerchantDetails(req.body || {});
    if (error) return res.status(400).json({ error });
    const apiKey = String(req.body?.api_key || '').trim();
    const masked = apiKey ? `••••${apiKey.slice(-4)}` : null;
    const { rows } = await pool.query(
      `INSERT INTO payment_merchants (provider, merchant_name, upi_or_address, api_key_masked, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING *`,
      [merchant.provider, merchant.merchant_name, merchant.upi_or_address, masked]
    );
    return res.status(201).json({ merchant: rows[0] });
  } catch (err) {
    console.error('Create merchant error:', err);
    return res.status(500).json({ error: 'Failed to save merchant.' });
  }
});

/**
 * PATCH /api/admin/merchants/:id
 */
router.patch('/merchants/:id', async (req, res) => {
  try {
    const merchantId = Number(req.params.id);
    if (!Number.isInteger(merchantId) || merchantId <= 0 || merchantId > 2_147_483_647) {
      return res.status(400).json({ error: 'Invalid merchant ID.' });
    }

    const result = await withTransaction(async (client) => {
      const { rows: [current] } = await client.query(
        'SELECT * FROM payment_merchants WHERE id = $1 FOR UPDATE',
        [merchantId]
      );
      if (!current) return { error: 'Merchant not found.', status: 404 };

      const { merchant, error } = validateMerchantDetails({ ...current, ...req.body });
      if (error) return { error, status: 400 };
      const apiKey = String(req.body?.api_key || '').trim();
      const masked = apiKey ? `••••${apiKey.slice(-4)}` : current.api_key_masked;
      const { rows: [updated] } = await client.query(
        `UPDATE payment_merchants
         SET provider = $2, merchant_name = $3, upi_or_address = $4, api_key_masked = $5
         WHERE id = $1 RETURNING *`,
        [merchantId, merchant.provider, merchant.merchant_name, merchant.upi_or_address, masked]
      );
      return { merchant: updated };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (err) {
    console.error('Update merchant error:', err);
    return res.status(500).json({ error: 'Failed to update the payment gateway.' });
  }
});

/**
 * POST /api/admin/merchants/selection
 * Select a deposit merchant or advance to the next enabled UPI gateway.
 */
router.post('/merchants/selection', async (req, res) => {
  try {
    const requestedId = req.body?.merchant_id;
    const rotate = requestedId === undefined;
    const merchantId = Number(requestedId);
    if (!rotate && (!Number.isSafeInteger(merchantId) || merchantId <= 0)) {
      return res.status(400).json({ error: 'Invalid merchant ID.' });
    }

    const selected = await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO site_settings (key, value) VALUES ('payment_config', '{}'::jsonb)
         ON CONFLICT (key) DO NOTHING`
      );
      const configRes = await client.query(
        "SELECT value FROM site_settings WHERE key = 'payment_config' FOR UPDATE"
      );
      const { rows: merchants } = await client.query(
        'SELECT * FROM payment_merchants WHERE is_active = TRUE ORDER BY id ASC FOR SHARE'
      );
      const config = configRes.rows[0].value || {};
      let merchant;
      if (rotate) {
        const gateways = merchants.filter((entry) => !isUsdtMerchant(entry));
        if (gateways.length > 0) {
          const { upi } = getActiveMerchants(gateways, config);
          const currentIndex = gateways.findIndex((entry) => entry.id === upi.id);
          merchant = gateways[(currentIndex + 1) % gateways.length];
        }
      } else {
        merchant = merchants.find((entry) => entry.id === merchantId);
      }
      if (!merchant) return null;

      const key = isUsdtMerchant(merchant) ? 'active_usdt_merchant_id' : 'active_upi_merchant_id';
      await client.query(
        "UPDATE site_settings SET value = $1::jsonb, updated_at = NOW() WHERE key = 'payment_config'",
        [{ ...config, [key]: merchant.id }]
      );
      return merchant;
    });
    if (!selected) {
      return res.status(409).json({ error: rotate ? 'Enable a UPI gateway first.' : 'Enable this merchant before selecting it.' });
    }
    return res.json({ merchant: selected });
  } catch (err) {
    console.error('Select merchant error:', err);
    return res.status(500).json({ error: 'Failed to select the deposit merchant.' });
  }
});

/**
 * PATCH /api/admin/merchants/:id/toggle
 */
router.patch('/merchants/:id/toggle', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'UPDATE payment_merchants SET is_active = NOT is_active WHERE id = $1 RETURNING *',
      [Number(req.params.id)]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Merchant not found.' });
    return res.json({ merchant: rows[0] });
  } catch (err) {
    console.error('Toggle merchant error:', err);
    return res.status(500).json({ error: 'Failed to toggle merchant.' });
  }
});

/**
 * DELETE /api/admin/merchants/:id
 */
router.delete('/merchants/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM payment_merchants WHERE id = $1', [
      Number(req.params.id),
    ]);
    if (rowCount === 0) return res.status(404).json({ error: 'Merchant not found.' });
    return res.json({ deleted: true });
  } catch (err) {
    console.error('Delete merchant error:', err);
    return res.status(500).json({ error: 'Failed to delete merchant.' });
  }
});

/**
 * POST /api/admin/transactions/:id/decision
 */
router.post('/transactions/:id/decision', async (req, res) => {
  try {
    const txnId = Number(req.params.id);
    const decision = String(req.body?.decision || '').toUpperCase();
    const note = String(req.body?.note || '').trim();

    const decisions = {
      APPROVE: { status: 'APPROVED', note: 'Approved by Finance Admin' },
      REJECT: { status: 'REJECTED', note: 'Rejected by Finance Admin' },
      MARK_PAID: { status: 'COMPLETED', note: 'Marked paid by Finance Admin' },
    };
    if (!Object.hasOwn(decisions, decision)) {
      return res.status(400).json({ error: 'Decision must be APPROVE, REJECT, or MARK_PAID.' });
    }

    const updatedTxn = await withTransaction(async (client) => {
      const txnRes = await client.query(
        `SELECT wt.*, u.created_at AS account_created_at
         FROM wallet_transactions wt
         JOIN users u ON u.id = wt.user_id
         WHERE wt.id = $1 FOR UPDATE OF wt`,
        [txnId]
      );
      if (txnRes.rows.length === 0) {
        const err = new Error('Transaction not found.');
        err.status = 404;
        throw err;
      }
      const txn = txnRes.rows[0];
      const markPaid = decision === 'MARK_PAID';
      const canDecide = markPaid
        ? txn.txn_type === 'WITHDRAWAL' && txn.status === 'APPROVED'
        : ['DEPOSIT', 'WITHDRAWAL'].includes(txn.txn_type) && txn.status === 'PENDING';
      if (!canDecide) {
        const err = new Error(markPaid ? 'Only approved withdrawals can be marked paid.' : `Transaction already ${txn.status}.`);
        err.status = 409;
        throw err;
      }

      const amount = Number(txn.amount);

      if (txn.txn_type === 'WITHDRAWAL' && decision !== 'REJECT') {
        const methodError = getWithdrawalMethodError(txn.rail, amount);
        const waiting = txn.rail === 'UPI' && !getUpiEligibility(txn.account_created_at).eligible;
        if (methodError || waiting) {
          const err = new Error(methodError || UPI_WAIT_MESSAGE);
          err.status = methodError ? 400 : 403;
          throw err;
        }
      }

      if (txn.txn_type === 'DEPOSIT' && decision === 'APPROVE') {
        await client.query(
          'UPDATE users SET deposit_balance = deposit_balance + $1 WHERE id = $2',
          [amount, txn.user_id]
        );
      } else if (txn.txn_type === 'WITHDRAWAL' && decision === 'REJECT') {
        await client.query(
          'UPDATE users SET winning_balance = winning_balance + $1 WHERE id = $2',
          [amount, txn.user_id]
        );
      }

      const upd = await client.query(
        `UPDATE wallet_transactions
         SET status = $1, admin_note = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [decisions[decision].status, note || decisions[decision].note, txnId]
      );
      return upd.rows[0];
    });

    return res.json({ transaction: { ...updatedTxn, amount: Number(updatedTxn.amount) } });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Transaction decision error:', err);
    return res.status(500).json({ error: 'Failed to process transaction.' });
  }
});

/**
 * GET /api/admin/support
 */
router.get('/support', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT st.*, u.full_name, u.email, u.mobile
      FROM support_tickets st
      JOIN users u ON u.id = st.user_id
      ORDER BY CASE st.status WHEN 'OPEN' THEN 1 WHEN 'IN_PROGRESS' THEN 2 ELSE 3 END, st.created_at DESC
    `);
    return res.json({ tickets: rows });
  } catch (err) {
    console.error('Admin support error:', err);
    return res.status(500).json({ error: 'Failed to load support tickets.' });
  }
});

/**
 * PATCH /api/admin/support/:id
 */
router.patch('/support/:id', async (req, res) => {
  try {
    const status = String(req.body?.status || 'IN_PROGRESS').toUpperCase();
    const adminReply = String(req.body?.admin_reply || '').trim();
    if (!['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid ticket status.' });
    }
    const { rows } = await pool.query(
      `UPDATE support_tickets
       SET status = $1, admin_reply = COALESCE(NULLIF($2, ''), admin_reply), updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [status, adminReply, Number(req.params.id)]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Ticket not found.' });
    return res.json({ ticket: rows[0] });
  } catch (err) {
    console.error('Admin update support error:', err);
    return res.status(500).json({ error: 'Failed to update support ticket.' });
  }
});

/**
 * GET /api/admin/settings & PUT /api/admin/settings
 */
router.get('/settings', async (_req, res) => {
  const { rows } = await pool.query(`SELECT value FROM site_settings WHERE key = 'support_widgets'`);
  return res.json({
    settings: rows[0]?.value || {
      whatsapp_enabled: true,
      whatsapp_number: '919876543210',
      telegram_enabled: true,
      telegram_handle: 'tambola_pro',
      mega_jackpot_text: 'Daily 5Cr Pool is Active',
    },
  });
});

router.put('/settings', async (req, res) => {
  try {
    const currentRes = await pool.query(`SELECT value FROM site_settings WHERE key = 'support_widgets'`);
    const current = currentRes.rows[0]?.value || {};
    const nextValue = {
      whatsapp_enabled: req.body?.whatsapp_enabled ?? current.whatsapp_enabled ?? true,
      whatsapp_number: String(req.body?.whatsapp_number ?? current.whatsapp_number ?? '919876543210').trim(),
      telegram_enabled: req.body?.telegram_enabled ?? current.telegram_enabled ?? true,
      telegram_handle: String(req.body?.telegram_handle ?? current.telegram_handle ?? 'tambola_pro')
        .replace(/^@/, '')
        .trim(),
      mega_jackpot_text: String(req.body?.mega_jackpot_text ?? current.mega_jackpot_text ?? 'Daily 5Cr Pool is Active').trim(),
    };

    await pool.query(
      `INSERT INTO site_settings (key, value, updated_at)
       VALUES ('support_widgets', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(nextValue)]
    );

    return res.json({ settings: nextValue });
  } catch (err) {
    console.error('Update settings error:', err);
    return res.status(500).json({ error: 'Failed to save settings.' });
  }
});

export default router;
