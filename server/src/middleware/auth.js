import { verifyToken } from '../utils/crypto.js';
import { pool } from '../db/pool.js';

/**
 * Extract Bearer token from Authorization header or ?token= query param (for SSE).
 */
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  if (typeof req.query.token === 'string' && req.query.token.length > 0) {
    return req.query.token;
  }
  return null;
}

/**
 * Require a valid player JWT and active user row.
 */
export async function requirePlayerAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const decoded = verifyToken(token);
    if (decoded.role !== 'player' || !decoded.userId) {
      return res.status(403).json({ error: 'Player access required' });
    }
    const { rows } = await pool.query(
      `SELECT id, full_name, email, country_code, mobile, referral_code,
              deposit_balance, winning_balance, preferred_currency, status, created_at
       FROM users WHERE id = $1`,
      [decoded.userId]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Account not found' });
    }
    if (rows[0].status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account suspended. Contact support.' });
    }
    req.user = rows[0];
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

/**
 * Optionally attach authenticated player without failing if absent.
 */
export async function optionalPlayerAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) return next();
    const decoded = verifyToken(token);
    if (decoded.role === 'player' && decoded.userId) {
      const { rows } = await pool.query(
        'SELECT id, full_name, email, status FROM users WHERE id = $1',
        [decoded.userId]
      );
      if (rows[0]?.status === 'ACTIVE') {
        req.user = rows[0];
      }
    }
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

/**
 * Require a valid admin JWT.
 */
export async function requireAdminAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Admin authentication required' });
    }
    const decoded = verifyToken(token);
    if (decoded.role !== 'admin' || !decoded.adminId) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { rows } = await pool.query(
      'SELECT id, username FROM admin_users WHERE id = $1',
      [decoded.adminId]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Admin account not found' });
    }
    req.admin = rows[0];
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired admin session' });
  }
}
