import express from 'express';
import crypto from 'crypto';
import { pool } from '../db/pool.js';
import { requirePlayerAuth } from '../middleware/auth.js';

const router = express.Router();

/**
 * GET /api/support
 * Fetch support tickets submitted by the authenticated player.
 */
router.get('/', requirePlayerAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, ticket_number, category, priority, ref_code, message, admin_reply, status, created_at, updated_at
       FROM support_tickets
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.json({ tickets: rows });
  } catch (err) {
    console.error('Get support tickets error:', err);
    return res.status(500).json({ error: 'Failed to load support tickets.' });
  }
});

/**
 * POST /api/support
 * Submit a new player support ticket.
 */
router.post('/', requirePlayerAuth, async (req, res) => {
  try {
    const category = String(req.body?.category || 'General').trim();
    const priority = String(req.body?.priority || 'MEDIUM').toUpperCase();
    const refCode = String(req.body?.ref_code || '').trim() || null;
    const message = String(req.body?.message || '').trim();

    if (!message || message.length < 8) {
      return res.status(400).json({ error: 'Please enter a message (at least 8 characters).' });
    }
    if (!['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)) {
      return res.status(400).json({ error: 'Invalid priority level.' });
    }

    const ticketNumber = `SUP-${crypto.randomInt(100000, 999999)}`;
    const { rows } = await pool.query(
      `INSERT INTO support_tickets (ticket_number, user_id, category, priority, ref_code, message)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [ticketNumber, req.user.id, category, priority, refCode, message]
    );

    return res.status(201).json({ ticket: rows[0] });
  } catch (err) {
    console.error('Create support ticket error:', err);
    return res.status(500).json({ error: 'Failed to submit support ticket.' });
  }
});

export default router;
