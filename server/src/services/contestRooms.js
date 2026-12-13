import crypto from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { minimumTicketsToStart, TIER_DEFAULTS } from '../utils/tambola.js';
import { calculateRoomFinance } from './roomFinance.js';

const AUTOMATION_KEY = 'contest_room_automation';
const AUTOMATIC_ROOM = {
  title: TIER_DEFAULTS.SILVER.label,
  tier: 'SILVER',
  ticket_price: TIER_DEFAULTS.SILVER.defaultPrice,
  max_tickets: TIER_DEFAULTS.SILVER.defaultMaxTickets,
  starts_in_mins: 5,
  draw_interval_sec: 6,
  auto_draw: true,
};

export async function createContestRoom(
  client,
  { title, tier, ticket_price, max_tickets, starts_in_seconds, starts_in_mins, draw_interval_sec, auto_draw },
  { automatic = false } = {}
) {
  const delaySeconds = starts_in_seconds ?? starts_in_mins * 60;
  const { prizes_config } = calculateRoomFinance(ticket_price, 0);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const roomCode = `TWP-${crypto.randomInt(100, 999)}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
    const { rows: [room] } = await client.query(
      `INSERT INTO contest_rooms (
        room_code, title, tier, ticket_price, max_tickets, starts_at, draw_interval_sec,
        auto_draw, prizes_config, auto_created, single_prize_per_player, dynamic_prizes
      ) VALUES ($1, $2, $3, $4, $5, clock_timestamp() + $6::bigint * INTERVAL '1 second',
                $7, $8, $9::jsonb, $10, TRUE, TRUE)
      ON CONFLICT (room_code) DO NOTHING
      RETURNING *`,
      [
        roomCode, title, tier, ticket_price, max_tickets, delaySeconds,
        draw_interval_sec, auto_draw, JSON.stringify(prizes_config), automatic,
      ]
    );
    if (room) return { ...room, min_tickets_to_start: minimumTicketsToStart(room.max_tickets) };
  }
  throw new Error('Could not assign an unused contest room code.');
}

function automationSettings(enabled) {
  return { enabled, ...AUTOMATIC_ROOM };
}

export async function getRoomAutomation() {
  const { rows: [setting] } = await pool.query('SELECT value FROM site_settings WHERE key = $1', [AUTOMATION_KEY]);
  return automationSettings(setting?.value?.enabled === true);
}

async function createNextAutomaticRoom(client) {
  const { rowCount } = await client.query(
    "SELECT id FROM contest_rooms WHERE auto_created AND status IN ('UPCOMING', 'LIVE', 'PAUSED') LIMIT 1"
  );
  if (rowCount > 0) return null;
  return createContestRoom(client, AUTOMATIC_ROOM, { automatic: true });
}

export async function setRoomAutomation(enabled) {
  return withTransaction(async (client) => {
    // The settings row serializes creation across admin requests and workers.
    await client.query(
      `INSERT INTO site_settings (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [AUTOMATION_KEY, { enabled }]
    );
    const room = enabled ? await createNextAutomaticRoom(client) : null;
    return { automation: automationSettings(enabled), room };
  });
}

export async function ensureAutomaticRoom() {
  return withTransaction(async (client) => {
    const { rows: [setting] } = await client.query(
      'SELECT value FROM site_settings WHERE key = $1 FOR UPDATE',
      [AUTOMATION_KEY]
    );
    if (setting?.value?.enabled !== true) return null;
    return createNextAutomaticRoom(client);
  });
}
