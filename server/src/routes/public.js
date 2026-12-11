import express from 'express';
import { pool } from '../db/pool.js';

const router = express.Router();

const DEFAULT_PUBLIC_SETTINGS = {
  whatsapp_enabled: true,
  whatsapp_number: '919876543210',
  telegram_enabled: true,
  telegram_handle: 'tambola_pro',
  mega_jackpot_text: 'Daily 5Cr Pool is Active',
};

/**
 * GET /api/public/settings
 * Public configuration for support widgets and platform metadata.
 */
router.get('/settings', async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT value FROM site_settings WHERE key = 'support_widgets'`);
    const supportWidgets = { ...DEFAULT_PUBLIC_SETTINGS, ...(rows[0]?.value || {}) };
    return res.json({ settings: supportWidgets });
  } catch (err) {
    console.error('Public settings error:', err);
    return res.json({ settings: DEFAULT_PUBLIC_SETTINGS });
  }
});

export default router;
