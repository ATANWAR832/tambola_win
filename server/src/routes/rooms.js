import express from 'express';
import crypto from 'crypto';
import { pool, withTransaction } from '../db/pool.js';
import { optionalPlayerAuth, requirePlayerAuth } from '../middleware/auth.js';
import { generateTambolaTicket, validatePrizeClaim } from '../utils/tambola.js';
import { broadcastRoomEvent, subscribeRoomStream } from '../services/drawEngine.js';

const router = express.Router();

function formatRoomSummary(row) {
  return {
    id: row.id,
    room_code: row.room_code,
    title: row.title,
    tier: row.tier,
    ticket_price: Number(row.ticket_price),
    max_tickets: row.max_tickets,
    tickets_sold: row.tickets_sold,
    prize_pool: Number(row.prize_pool),
    status: row.status,
    starts_at: row.starts_at,
    draw_interval_sec: row.draw_interval_sec,
    auto_draw: row.auto_draw,
    single_prize_per_player: row.single_prize_per_player,
    called_numbers: Array.isArray(row.called_numbers) ? row.called_numbers : [],
    current_ball: row.current_ball,
    prizes_config: Array.isArray(row.prizes_config) ? row.prizes_config : [],
    my_tickets_count: Number(row.my_tickets_count || 0),
    created_at: row.created_at,
  };
}

/**
 * GET /api/rooms
 * List contest rooms with optional player ticket count.
 */
router.get('/', optionalPlayerAuth, async (req, res) => {
  try {
    const userId = req.user?.id || 0;
    const { rows } = await pool.query(
      `SELECT r.*,
              (SELECT COUNT(*)::int FROM tickets t WHERE t.room_id = r.id AND t.user_id = $1) AS my_tickets_count
       FROM contest_rooms r
       ORDER BY
         CASE r.status
           WHEN 'LIVE' THEN 1
           WHEN 'UPCOMING' THEN 2
           WHEN 'PAUSED' THEN 3
           ELSE 4
         END,
         r.starts_at ASC`,
      [userId]
    );

    const claimsRes = await pool.query(
      `SELECT room_id, prize_key, COUNT(*)::int AS claimed_count
       FROM prize_claims
       GROUP BY room_id, prize_key`
    );

    const claimCountsByRoom = {};
    for (const row of claimsRes.rows) {
      if (!claimCountsByRoom[row.room_id]) claimCountsByRoom[row.room_id] = {};
      claimCountsByRoom[row.room_id][row.prize_key] = row.claimed_count;
    }

    const rooms = rows.map((r) => {
      const formatted = formatRoomSummary(r);
      const roomClaimCounts = claimCountsByRoom[r.id] || {};
      formatted.prizes_config = formatted.prizes_config.map((p) => ({
        ...p,
        claimed_count: roomClaimCounts[p.key] || 0,
      }));
      return formatted;
    });

    return res.json({ rooms });
  } catch (err) {
    console.error('List rooms error:', err);
    return res.status(500).json({ error: 'Failed to load contest rooms.' });
  }
});

/**
 * GET /api/rooms/:id
 * Fetch full live arena state for a room including player tickets and prize winners.
 */
router.get('/:id', requirePlayerAuth, async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    if (!Number.isInteger(roomId)) {
      return res.status(400).json({ error: 'Invalid room ID.' });
    }

    const [roomRes, ticketsRes, claimsRes] = await Promise.all([
      pool.query('SELECT * FROM contest_rooms WHERE id = $1', [roomId]),
      pool.query(
        'SELECT id, ticket_code, grid, daubed_numbers, created_at FROM tickets WHERE room_id = $1 AND user_id = $2 ORDER BY id ASC',
        [roomId, req.user.id]
      ),
      pool.query(
        `SELECT pc.id, pc.prize_key, pc.prize_label, pc.payout_amount, pc.claimed_at, pc.ticket_id,
                u.full_name AS winner_name, t.ticket_code, (pc.user_id = $2) AS is_mine
         FROM prize_claims pc
         JOIN users u ON u.id = pc.user_id
         JOIN tickets t ON t.id = pc.ticket_id
         WHERE pc.room_id = $1
         ORDER BY pc.claimed_at DESC`,
        [roomId, req.user.id]
      ),
    ]);

    if (roomRes.rows.length === 0) {
      return res.status(404).json({ error: 'Contest room not found.' });
    }

    const room = formatRoomSummary({
      ...roomRes.rows[0],
      my_tickets_count: ticketsRes.rows.length,
    });

    const claimCounts = {};
    for (const c of claimsRes.rows) {
      claimCounts[c.prize_key] = (claimCounts[c.prize_key] || 0) + 1;
    }
    room.prizes_config = room.prizes_config.map((p) => ({
      ...p,
      claimed_count: claimCounts[p.key] || 0,
    }));

    return res.json({
      room,
      tickets: ticketsRes.rows,
      claims: claimsRes.rows.map((c) => ({
        ...c,
        payout_amount: Number(c.payout_amount),
      })),
    });
  } catch (err) {
    console.error('Get room error:', err);
    return res.status(500).json({ error: 'Failed to load live room.' });
  }
});

/**
 * GET /api/rooms/:id/stream
 * Server-Sent Events stream for real-time ball draws, status updates, and claims.
 */
router.get('/:id/stream', requirePlayerAuth, async (req, res) => {
  const roomId = Number(req.params.id);
  if (!Number.isInteger(roomId)) {
    return res.status(400).json({ error: 'Invalid room ID.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const { rows } = await pool.query(
      'SELECT id, status, current_ball, called_numbers, starts_at FROM contest_rooms WHERE id = $1',
      [roomId]
    );
    if (rows.length > 0) {
      res.write(`event: init\ndata: ${JSON.stringify(rows[0])}\n\n`);
    }
  } catch {
    // Stream continues safely
  }

  const unsubscribe = subscribeRoomStream(roomId, res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      unsubscribe();
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

/**
 * POST /api/rooms/:id/buy
 * Atomically purchase 1..6 Tambola tickets using player wallet balances.
 */
router.post('/:id/buy', requirePlayerAuth, async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const quantity = Number(req.body?.quantity || 1);
    if (!Number.isInteger(roomId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 6) {
      return res.status(400).json({ error: 'Quantity must be between 1 and 6 tickets.' });
    }

    const result = await withTransaction(async (client) => {
      const roomRes = await client.query(
        'SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE',
        [roomId]
      );
      if (roomRes.rows.length === 0) {
        const err = new Error('Contest room not found.');
        err.status = 404;
        throw err;
      }
      const room = roomRes.rows[0];
      if (room.status === 'COMPLETED') {
        const err = new Error('This contest has already completed.');
        err.status = 400;
        throw err;
      }
      if (room.tickets_sold + quantity > room.max_tickets) {
        const err = new Error(`Only ${room.max_tickets - room.tickets_sold} tickets remain in this pool.`);
        err.status = 400;
        throw err;
      }

      const existingCountRes = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM tickets WHERE room_id = $1 AND user_id = $2',
        [roomId, req.user.id]
      );
      if (existingCountRes.rows[0].cnt + quantity > 12) {
        const err = new Error('Maximum 12 tickets per player allowed in a single room.');
        err.status = 400;
        throw err;
      }

      const userRes = await client.query(
        'SELECT deposit_balance, winning_balance FROM users WHERE id = $1 FOR UPDATE',
        [req.user.id]
      );
      const depositBal = Number(userRes.rows[0].deposit_balance);
      const winningBal = Number(userRes.rows[0].winning_balance);
      const totalCost = Number(room.ticket_price) * quantity;

      if (depositBal + winningBal < totalCost) {
        const err = new Error(`Insufficient balance. Need ₹${totalCost.toFixed(2)} (Deposit + Winnings).`);
        err.status = 400;
        throw err;
      }

      const deductFromDeposit = Math.min(depositBal, totalCost);
      const deductFromWinning = totalCost - deductFromDeposit;

      const updatedUserRes = await client.query(
        `UPDATE users
         SET deposit_balance = deposit_balance - $1,
             winning_balance = winning_balance - $2
         WHERE id = $3
         RETURNING deposit_balance, winning_balance`,
        [deductFromDeposit, deductFromWinning, req.user.id]
      );

      const newTickets = [];
      for (let i = 0; i < quantity; i += 1) {
        const grid = generateTambolaTicket();
        const ticketCode = `${room.room_code}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const tRes = await client.query(
          `INSERT INTO tickets (room_id, user_id, ticket_code, grid)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING id, ticket_code, grid, daubed_numbers, created_at`,
          [roomId, req.user.id, ticketCode, JSON.stringify(grid)]
        );
        newTickets.push(tRes.rows[0]);
      }

      const updatedRoomRes = await client.query(
        `UPDATE contest_rooms
         SET tickets_sold = tickets_sold + $1
         WHERE id = $2
         RETURNING *`,
        [quantity, roomId]
      );

      await client.query(
        `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, status, admin_note)
         VALUES ($1, 'TICKET_BUY', 'INTERNAL', $2, $3, 'COMPLETED', $4)`,
        [
          req.user.id,
          totalCost,
          room.room_code,
          `Purchased ${quantity} ticket(s) in ${room.title}`,
        ]
      );

      return {
        tickets: newTickets,
        room: updatedRoomRes.rows[0],
        balances: {
          deposit_balance: Number(updatedUserRes.rows[0].deposit_balance),
          winning_balance: Number(updatedUserRes.rows[0].winning_balance),
        },
      };
    });

    broadcastRoomEvent(roomId, 'tickets_sold', {
      roomId,
      tickets_sold: result.room.tickets_sold,
    });

    return res.status(201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Buy tickets error:', err);
    return res.status(500).json({ error: 'Failed to purchase tickets.' });
  }
});

/**
 * POST /api/rooms/:id/tickets/:ticketId/daub
 * Persist player daubing on a ticket number that has already been called.
 */
router.post('/:id/tickets/:ticketId/daub', requirePlayerAuth, async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const ticketId = Number(req.params.ticketId);
    const num = Number(req.body?.number);
    if (!Number.isInteger(num) || num < 1 || num > 90) {
      return res.status(400).json({ error: 'Invalid Tambola number.' });
    }

    const [roomRes, ticketRes] = await Promise.all([
      pool.query('SELECT called_numbers FROM contest_rooms WHERE id = $1', [roomId]),
      pool.query('SELECT * FROM tickets WHERE id = $1 AND room_id = $2 AND user_id = $3', [
        ticketId,
        roomId,
        req.user.id,
      ]),
    ]);

    if (roomRes.rows.length === 0 || ticketRes.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket or room not found.' });
    }

    const called = roomRes.rows[0].called_numbers || [];
    if (!called.includes(num)) {
      return res.status(400).json({ error: `Number ${num} has not been called yet.` });
    }

    const ticket = ticketRes.rows[0];
    const gridNums = ticket.grid.flat().filter((n) => n !== null);
    if (!gridNums.includes(num)) {
      return res.status(400).json({ error: 'Number is not on this ticket.' });
    }

    const currentDaubed = new Set(ticket.daubed_numbers || []);
    if (currentDaubed.has(num)) {
      currentDaubed.delete(num);
    } else {
      currentDaubed.add(num);
    }

    const updated = Array.from(currentDaubed);
    await pool.query('UPDATE tickets SET daubed_numbers = $1::jsonb WHERE id = $2', [
      JSON.stringify(updated),
      ticketId,
    ]);

    return res.json({ ticketId, daubed_numbers: updated });
  } catch (err) {
    console.error('Daub error:', err);
    return res.status(500).json({ error: 'Failed to update daubed number.' });
  }
});

/**
 * POST /api/rooms/:id/claim
 * Server-authoritative Tambola prize verification and payout crediting.
 */
router.post('/:id/claim', requirePlayerAuth, async (req, res) => {
  try {
    const roomId = Number(req.params.id);
    const ticketId = Number(req.body?.ticket_id);
    const prizeKey = String(req.body?.prize_key || '').toUpperCase();

    if (!Number.isInteger(roomId) || !Number.isInteger(ticketId) || !prizeKey) {
      return res.status(400).json({ error: 'room, ticket_id, and prize_key are required.' });
    }

    const claimResult = await withTransaction(async (client) => {
      const roomRes = await client.query(
        'SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE',
        [roomId]
      );
      if (roomRes.rows.length === 0) {
        const err = new Error('Contest room not found.');
        err.status = 404;
        throw err;
      }
      const room = roomRes.rows[0];
      if (room.status === 'UPCOMING') {
        const err = new Error('Game has not started yet.');
        err.status = 400;
        throw err;
      }

      const ticketRes = await client.query(
        'SELECT * FROM tickets WHERE id = $1 AND room_id = $2 AND user_id = $3 FOR UPDATE',
        [ticketId, roomId, req.user.id]
      );
      if (ticketRes.rows.length === 0) {
        const err = new Error('Ticket not found for your account in this room.');
        err.status = 404;
        throw err;
      }
      const ticket = ticketRes.rows[0];

      const prizes = Array.isArray(room.prizes_config) ? room.prizes_config : [];
      const prizeCfg = prizes.find((p) => p.key === prizeKey);
      if (!prizeCfg) {
        const err = new Error('Invalid prize category for this room.');
        err.status = 400;
        throw err;
      }

      const { rows: previousClaims } = await client.query(
        'SELECT ticket_id, user_id, prize_key FROM prize_claims WHERE room_id = $1',
        [roomId]
      );
      if (room.single_prize_per_player && previousClaims.some((claim) => claim.user_id === req.user.id)) {
        const err = new Error('You already won a prize in this room. Each player can claim one prize.');
        err.status = 409;
        throw err;
      }
      if (prizeKey === 'SECOND_FULL_HOUSE' && !previousClaims.some((claim) => claim.prize_key === 'FULL_HOUSE')) {
        const err = new Error('The 1st Full House must be claimed first.');
        err.status = 409;
        throw err;
      }
      const existingClaimsForKey = previousClaims.filter((claim) => claim.prize_key === prizeKey);
      if (existingClaimsForKey.some((claim) => claim.ticket_id === ticketId)) {
        const err = new Error(`${prizeCfg.label} has already been claimed on this ticket.`);
        err.status = 409;
        throw err;
      }
      if (existingClaimsForKey.length >= Number(prizeCfg.max_winners)) {
        const err = new Error(`All ${prizeCfg.max_winners} winner slots for ${prizeCfg.label} are already claimed.`);
        err.status = 409;
        throw err;
      }

      const calledNumbers = Array.isArray(room.called_numbers) ? room.called_numbers : [];
      if (!validatePrizeClaim(ticket.grid, calledNumbers, prizeKey)) {
        const err = new Error(`Bogus claim rejected! Not all numbers required for ${prizeCfg.label} have been called yet.`);
        err.status = 400;
        throw err;
      }

      const payout = Number(prizeCfg.payout_per_winner);
      const insertedClaim = await client.query(
        `INSERT INTO prize_claims (room_id, ticket_id, user_id, prize_key, prize_label, payout_amount)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [roomId, ticketId, req.user.id, prizeKey, prizeCfg.label, payout]
      );

      const userUpd = await client.query(
        `UPDATE users
         SET winning_balance = winning_balance + $1
         WHERE id = $2
         RETURNING deposit_balance, winning_balance`,
        [payout, req.user.id]
      );

      await client.query(
        `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, status, admin_note)
         VALUES ($1, 'PRIZE_WIN', 'INTERNAL', $2, $3, 'COMPLETED', $4)`,
        [
          req.user.id,
          payout,
          `${room.room_code}:${prizeKey}`,
          `Won ${prizeCfg.label} on ticket ${ticket.ticket_code}`,
        ]
      );

      // Mark room COMPLETED if every prize slot in the room has been filled
      const allClaimsRes = await client.query(
        'SELECT prize_key, COUNT(*)::int AS cnt FROM prize_claims WHERE room_id = $1 GROUP BY prize_key',
        [roomId]
      );
      const countMap = Object.fromEntries(allClaimsRes.rows.map((r) => [r.prize_key, r.cnt]));
      const allPrizesFilled = prizes.every((p) => (countMap[p.key] || 0) >= Number(p.max_winners));
      let newRoomStatus = room.status;
      if (allPrizesFilled && room.status !== 'COMPLETED') {
        await client.query(`UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = $1`, [roomId]);
        newRoomStatus = 'COMPLETED';
      }

      return {
        claim: {
          ...insertedClaim.rows[0],
          payout_amount: payout,
          winner_name: req.user.full_name,
          ticket_code: ticket.ticket_code,
        },
        balances: {
          deposit_balance: Number(userUpd.rows[0].deposit_balance),
          winning_balance: Number(userUpd.rows[0].winning_balance),
        },
        room_status: newRoomStatus,
      };
    });

    broadcastRoomEvent(roomId, 'claim_won', {
      roomId,
      claim: claimResult.claim,
      room_status: claimResult.room_status,
    });

    return res.status(201).json(claimResult);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Claim error:', err);
    return res.status(500).json({ error: 'Failed to process prize claim.' });
  }
});

export default router;
