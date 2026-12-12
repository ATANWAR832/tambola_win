import { pool, withTransaction } from '../db/pool.js';
import { minimumTicketsToStart, pickNextBall } from '../utils/tambola.js';
import { ensureAutomaticRoom } from './contestRooms.js';
import { cancelRoom } from './roomFinance.js';

const roomSubscribers = new Map();
const lastDrawTimestamp = new Map();
let engineTimer = null;
let tickInFlight = false;
let nextAutomaticRoomCheck = 0;

/**
 * Subscribe an Express SSE response stream to live updates for a room.
 */
export function subscribeRoomStream(roomId, res) {
  const key = String(roomId);
  if (!roomSubscribers.has(key)) {
    roomSubscribers.set(key, new Set());
  }
  roomSubscribers.get(key).add(res);

  return () => {
    const subs = roomSubscribers.get(key);
    if (!subs) return;
    subs.delete(res);
    if (subs.size === 0) roomSubscribers.delete(key);
  };
}

/**
 * Broadcast an event payload to all SSE clients listening on a room.
 */
export function broadcastRoomEvent(roomId, eventName, payload) {
  const subs = roomSubscribers.get(String(roomId));
  if (!subs || subs.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of subs) {
    try {
      res.write(serialized);
    } catch {
      subs.delete(res);
    }
  }
}

/**
 * Draw the next uncalled number (1..90) for a room and persist to PostgreSQL.
 */
export async function callNextBallForRoom(roomId, force = false) {
  const updatedRoom = await withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM contest_rooms WHERE id = $1 FOR UPDATE',
      [roomId]
    );
    if (rows.length === 0) return null;
    const room = rows[0];
    if (room.status !== 'LIVE' || room.claims_close_at) {
      if (force) throw Object.assign(new Error('Only a live draw with balls remaining can call the next number.'), { status: 409 });
      return room;
    }

    const called = Array.isArray(room.called_numbers) ? [...room.called_numbers] : [];
    const nextBall = pickNextBall(called);

    if (nextBall === null) {
      const doneRes = await client.query(
        `UPDATE contest_rooms SET status = 'COMPLETED' WHERE id = $1 RETURNING *`,
        [roomId]
      );
      return doneRes.rows[0];
    }

    called.push(nextBall);
    const lastBall = called.length === 90;
    const nextStatus = lastBall && !room.dynamic_prizes ? 'COMPLETED' : room.status;
    const upd = await client.query(
      `UPDATE contest_rooms
       SET called_numbers = $1::jsonb, current_ball = $2, status = $3,
           claims_close_at = CASE WHEN $5 THEN clock_timestamp() + INTERVAL '60 seconds' ELSE claims_close_at END
       WHERE id = $4
       RETURNING *`,
      [JSON.stringify(called), nextBall, nextStatus, roomId, lastBall && room.dynamic_prizes]
    );
    return upd.rows[0];
  });

  if (!updatedRoom) return null;
  lastDrawTimestamp.set(String(roomId), Date.now());
  broadcastRoomEvent(roomId, 'ball_called', {
    roomId: updatedRoom.id,
    status: updatedRoom.status,
    current_ball: updatedRoom.current_ball,
    called_numbers: updatedRoom.called_numbers,
    claims_close_at: updatedRoom.claims_close_at,
  });
  return updatedRoom;
}

// Recheck the deadline and ticket count under the same lock used for purchases and admin actions.
export async function processScheduledStart(roomId) {
  const room = await withTransaction(async (client) => {
    const { rows: [current] } = await client.query(
      `SELECT * FROM contest_rooms
       WHERE id = $1 AND status = 'UPCOMING' AND starts_at <= clock_timestamp() FOR UPDATE`,
      [roomId]
    );
    if (!current) return null;
    if (current.tickets_sold < minimumTicketsToStart(current.max_tickets)) {
      return cancelRoom(client, current);
    }
    const { rows: [started] } = await client.query(
      `UPDATE contest_rooms SET status = 'LIVE',
         finalized_at = CASE WHEN dynamic_prizes THEN clock_timestamp() ELSE finalized_at END
       WHERE id = $1 RETURNING *`,
      [roomId]
    );
    return started;
  });
  if (!room) return;
  if (room.status === 'LIVE') lastDrawTimestamp.set(String(room.id), Date.now());
  broadcastRoomEvent(room.id, 'room_status', {
    roomId: room.id,
    status: room.status,
    current_ball: room.current_ball,
    called_numbers: room.called_numbers,
    finalized_at: room.finalized_at,
    sales_open: false,
  });
}

async function runEngineTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    const { rows: dueRooms } = await pool.query(
      "SELECT id FROM contest_rooms WHERE status = 'UPCOMING' AND starts_at <= NOW() ORDER BY id"
    );
    for (const room of dueRooms) {
      try {
        await processScheduledStart(room.id);
      } catch (err) {
        console.error(`Scheduled start failed for room ${room.id}:`, err.message);
      }
    }

    const { rows: closedRooms } = await pool.query(
      `UPDATE contest_rooms SET status = 'COMPLETED'
       WHERE status IN ('LIVE', 'PAUSED') AND claims_close_at <= clock_timestamp()
       RETURNING id, status`
    );
    for (const room of closedRooms) broadcastRoomEvent(room.id, 'room_status', { status: room.status });

    const { rows: liveRooms } = await pool.query(
      `SELECT id, draw_interval_sec
       FROM contest_rooms
       WHERE status = 'LIVE' AND auto_draw = TRUE AND claims_close_at IS NULL`
    );

    const now = Date.now();
    for (const room of liveRooms) {
      const key = String(room.id);
      const last = lastDrawTimestamp.get(key) || 0;
      const intervalMs = Math.max(2, Number(room.draw_interval_sec || 5)) * 1000;
      if (now - last >= intervalMs) {
        await callNextBallForRoom(room.id);
      }
    }
    if (now >= nextAutomaticRoomCheck) {
      nextAutomaticRoomCheck = now + 5000;
      await ensureAutomaticRoom();
    }
  } catch (err) {
    console.error('Draw engine tick error:', err.message);
  } finally {
    tickInFlight = false;
  }
}

/**
 * Start the background Tambola draw ticker.
 */
export function startDrawEngine() {
  if (engineTimer) return;
  engineTimer = setInterval(runEngineTick, 1000);
}

/**
 * Stop the background Tambola draw ticker cleanly.
 */
export function stopDrawEngine() {
  if (engineTimer) {
    clearInterval(engineTimer);
    engineTimer = null;
  }
  nextAutomaticRoomCheck = 0;
}
