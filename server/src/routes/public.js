import express from 'express';
import { pool } from '../db/pool.js';
import { DEFAULT_SUPPORT_SETTINGS, supportSettings } from '../services/supportSettings.js';

const router = express.Router();

/**
 * GET /api/public/settings
 * Public configuration for support widgets and platform metadata.
 */
router.get('/settings', async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT value FROM site_settings WHERE key = 'support_widgets'`);
    return res.json({ settings: supportSettings(rows[0]?.value) });
  } catch (err) {
    console.error('Public settings error:', err);
    return res.json({ settings: DEFAULT_SUPPORT_SETTINGS });
  }
});

/**
 * GET /api/public/winners
 * Recent verified prize winners for the customer winner ticker.
 */
router.get('/winners', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT pc.id, pc.prize_label, pc.payout_amount, pc.claimed_at,
             u.full_name, r.title AS room_title
      FROM prize_claims pc
      JOIN users u ON u.id = pc.user_id
      JOIN contest_rooms r ON r.id = pc.room_id
      ORDER BY pc.claimed_at DESC, pc.id DESC
      LIMIT 20
    `);
    return res.json({
      winners: rows.map((row) => ({
        id: row.id,
        winner_name: row.full_name,
        prize_label: row.prize_label,
        payout_amount: Number(row.payout_amount),
        room_title: row.room_title,
        claimed_at: row.claimed_at,
      })),
    });
  } catch (err) {
    console.error('Public winners feed error:', err);
    return res.json({ winners: [] });
  }
});

export default router;
