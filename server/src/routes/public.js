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

export default router;
