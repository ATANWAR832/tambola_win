import express from 'express';
import crypto from 'crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { pool, withTransaction } from '../db/pool.js';
import {
  generateReferralCode,
  hashPassword,
  signToken,
  verifyPassword,
} from '../utils/crypto.js';
import { requirePlayerAuth } from '../middleware/auth.js';

const router = express.Router();

const REFERRAL_SIGNUP_BONUS = 50;
let firebaseAuth;

function sanitizeUser(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    country_code: row.country_code,
    mobile: row.mobile,
    referral_code: row.referral_code,
    deposit_balance: Number(row.deposit_balance),
    winning_balance: Number(row.winning_balance),
    preferred_currency: row.preferred_currency,
    status: row.status,
    created_at: row.created_at,
  };
}

function sendPlayerSession(res, user, status = 200) {
  const token = signToken({ role: 'player', userId: user.id });
  return res.status(status).json({ token, user: sanitizeUser(user) });
}

function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

function registrationProfile({ full_name, country_code, mobile, referral_code, email }) {
  const fullName = String(full_name || '').trim();
  if (fullName.length < 2) {
    throw authError(400, 'Full name is required (min 2 characters).');
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw authError(400, 'Valid email address is required.');
  }
  const cleanMobile = String(mobile || '').replace(/\D/g, '');
  if (cleanMobile.length < 7 || cleanMobile.length > 15) {
    throw authError(400, 'Valid mobile number is required.');
  }
  return {
    fullName,
    email: cleanEmail,
    countryCode: String(country_code || '+91'),
    mobile: cleanMobile,
    referralCode: String(referral_code || '').trim().toUpperCase(),
  };
}

async function createPlayer(client, profile, passwordHash, firebaseIdentity = null) {
  let referrerId = null;
  if (profile.referralCode) {
    const refResult = await client.query(
      'SELECT id FROM users WHERE referral_code = $1',
      [profile.referralCode]
    );
    if (refResult.rows.length === 0) {
      throw authError(400, 'Referral code not found.');
    }
    referrerId = refResult.rows[0].id;
  }

  const startingDeposit = referrerId ? REFERRAL_SIGNUP_BONUS : 0;
  let newUser;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { rows } = await client.query(
      `INSERT INTO users (
        full_name, email, country_code, mobile, password_hash,
        referral_code, referred_by_user_id, deposit_balance, firebase_google_identity
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (referral_code) DO NOTHING
      RETURNING *`,
      [
        profile.fullName, profile.email, profile.countryCode, profile.mobile, passwordHash,
        generateReferralCode(), referrerId, startingDeposit, firebaseIdentity,
      ]
    );
    [newUser] = rows;
    if (newUser) break;
  }
  if (!newUser) throw authError(503, 'Could not assign a referral code. Please try again.');

  if (referrerId) {
    await client.query(
      'UPDATE users SET deposit_balance = deposit_balance + $1 WHERE id = $2',
      [REFERRAL_SIGNUP_BONUS, referrerId]
    );
    await client.query(
      `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, status, admin_note)
       VALUES ($1, 'REFERRAL_BONUS', 'INTERNAL', $2, $3, 'COMPLETED', $4),
              ($5, 'REFERRAL_BONUS', 'INTERNAL', $2, $3, 'COMPLETED', $6)`,
      [
        referrerId,
        REFERRAL_SIGNUP_BONUS,
        newUser.referral_code,
        `Referral signup bonus from ${newUser.full_name}`,
        newUser.id,
        `Welcome bonus for using referral code ${profile.referralCode}`,
      ]
    );
  }

  return newUser;
}

/**
 * POST /api/auth/register
 * Create a new player account, apply optional referral code, and return JWT.
 */
router.post('/register', async (req, res) => {
  try {
    const body = req.body || {};
    const profile = registrationProfile(body);
    const { password } = body;
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const user = await withTransaction(async (client) => {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [profile.email]);
      if (existing.rows.length > 0) {
        throw authError(409, 'An account with this email already exists.');
      }
      return createPlayer(client, profile, hashPassword(String(password)));
    });

    return sendPlayerSession(res, user, 201);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Registration failed.' });
  }
});

/**
 * POST /api/auth/login
 * Authenticate a player using email and password.
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [cleanEmail]);
    if (rows.length === 0 || !verifyPassword(String(password), rows[0].password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (rows[0].status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is suspended. Please contact support.' });
    }

    return sendPlayerSession(res, rows[0]);
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed.' });
  }
});

/**
 * POST /api/auth/forgot-password
 * Generate a password reset token for an existing account (dev/local preview returns code safely in dev only).
 */
router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Enter your Email Address first, then click Forgot Password.' });
    }
    const token = crypto.randomInt(100000, 999999).toString();
    const { rowCount } = await pool.query(
      `UPDATE users
       SET reset_token = $1, reset_expires_at = NOW() + INTERVAL '15 minutes'
       WHERE email = $2 AND password_hash IS NOT NULL`,
      [token, cleanEmail]
    );

    return res.json({
      message: 'If an account matches that email, a 6-digit password reset code has been issued.',
      ...(process.env.NODE_ENV !== 'production' && rowCount > 0 ? { dev_reset_code: token } : {}),
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Unable to initiate password reset.' });
  }
});

/**
 * POST /api/auth/reset-password
 * Complete password reset using email, 6-digit code, and new password.
 */
router.post('/reset-password', async (req, res) => {
  try {
    const { email, code, new_password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !code || !new_password || String(new_password).length < 6) {
      return res.status(400).json({ error: 'Valid email, 6-digit code, and new password (min 6 chars) are required.' });
    }
    const { rows } = await pool.query(
      `SELECT id FROM users
       WHERE email = $1 AND password_hash IS NOT NULL AND reset_token = $2 AND reset_expires_at > NOW()`,
      [cleanEmail, String(code).trim()]
    );
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }
    await pool.query(
      `UPDATE users SET password_hash = $1, reset_token = NULL, reset_expires_at = NULL WHERE id = $2`,
      [hashPassword(String(new_password)), rows[0].id]
    );
    return res.json({ message: 'Password updated successfully. Please sign in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ error: 'Failed to reset password.' });
  }
});

/**
 * POST /api/auth/google
 * Exchange a Firebase Google ID token for a player session.
 */
router.post('/google', async (req, res) => {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId || (process.env.NODE_ENV === 'production' && process.env.FIREBASE_AUTH_EMULATOR_HOST)) {
    return res.status(503).json({ error: 'Google sign-in is unavailable until Firebase is configured.' });
  }
  const body = req.body || {};
  if (typeof body.id_token !== 'string' || !body.id_token.trim()) {
    return res.status(400).json({ error: 'A Firebase ID token is required.' });
  }

  try {
    firebaseAuth ??= getAuth(initializeApp({ projectId }));
    const identity = await firebaseAuth.verifyIdToken(body.id_token);
    const email = identity.email?.trim().toLowerCase();
    if (identity.firebase?.sign_in_provider !== 'google.com' || !identity.email_verified || !email) {
      return res.status(403).json({ error: 'Sign in with a Google account that has a verified email address.' });
    }
    const identityKey = `${projectId}:${identity.uid}`;

    const result = await withTransaction(async (client) => {
      const { rows: [linked] } = await client.query(
        'SELECT * FROM users WHERE firebase_google_identity = $1',
        [identityKey]
      );
      if (linked) return { user: linked };

      const { rows: [account] } = await client.query(
        'SELECT * FROM users WHERE email = $1 FOR UPDATE',
        [email]
      );
      if (account) {
        if (account.status !== 'ACTIVE') {
          throw authError(403, 'Account is suspended. Please contact support.');
        }
        if (account.firebase_google_identity === identityKey) return { user: account };
        if (account.firebase_google_identity) {
          throw authError(409, 'A different Google sign-in is already linked to this player account.');
        }
        if (!body.password) return { next: 'password', email };
        if (typeof body.password !== 'string' || !verifyPassword(body.password, account.password_hash)) {
          throw authError(401, 'Incorrect TambolaWin password.');
        }
        const { rows: [user] } = await client.query(
          'UPDATE users SET firebase_google_identity = $1 WHERE id = $2 RETURNING *',
          [identityKey, account.id]
        );
        return { user };
      }

      if (body.full_name === undefined && body.mobile === undefined) {
        return { next: 'profile', email, full_name: identity.name || '' };
      }
      const profile = registrationProfile({ ...body, email });
      const user = await createPlayer(client, profile, null, identityKey);
      return { user, created: true };
    });

    if (result.next) return res.json(result);
    if (result.user.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is suspended. Please contact support.' });
    }
    return sendPlayerSession(res, result.user, result.created ? 201 : 200);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (['auth/argument-error', 'auth/id-token-expired', 'auth/invalid-id-token'].includes(err.code)) {
      return res.status(401).json({
        error: 'Google sign-in expired or is invalid. Please try again.',
        code: 'invalid_google_token',
      });
    }
    if (err.code === '23505') {
      return res.status(409).json({ error: 'This account changed during sign-in. Please try again.' });
    }
    console.error('Google sign-in error:', err.code || err.name);
    return res.status(500).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

/**
 * GET /api/auth/me
 * Return authenticated player profile, ticket history summary, and referral stats.
 */
router.get('/me', requirePlayerAuth, async (req, res) => {
  try {
    const [referralsRes, statsRes, ticketsRes] = await Promise.all([
      pool.query(
        `SELECT id, full_name, created_at FROM users WHERE referred_by_user_id = $1 ORDER BY created_at DESC`,
        [req.user.id]
      ),
      pool.query(
        `SELECT
          (SELECT COUNT(*)::int FROM tickets WHERE user_id = $1) AS total_tickets,
          (SELECT COUNT(*)::int FROM prize_claims WHERE user_id = $1) AS total_wins,
          (SELECT COALESCE(SUM(payout_amount), 0)::numeric FROM prize_claims WHERE user_id = $1) AS total_winnings`,
        [req.user.id]
      ),
      pool.query(
        `SELECT t.id, t.ticket_code, t.room_id, t.created_at,
                r.room_code, r.title AS room_title, r.status AS room_status, r.ticket_price
         FROM tickets t
         JOIN contest_rooms r ON r.id = t.room_id
         WHERE t.user_id = $1
         ORDER BY t.created_at DESC
         LIMIT 25`,
        [req.user.id]
      ),
    ]);

    return res.json({
      user: sanitizeUser(req.user),
      stats: {
        total_tickets: statsRes.rows[0].total_tickets,
        total_wins: statsRes.rows[0].total_wins,
        total_winnings: Number(statsRes.rows[0].total_winnings),
        referral_count: referralsRes.rows.length,
        referral_bonus_each: REFERRAL_SIGNUP_BONUS,
      },
      referrals: referralsRes.rows,
      recent_tickets: ticketsRes.rows,
    });
  } catch (err) {
    console.error('Get me error:', err);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

/**
 * PATCH /api/auth/currency
 * Persist preferred currency selector choice for the authenticated player.
 */
router.patch('/currency', requirePlayerAuth, async (req, res) => {
  const allowed = ['INR', 'USD', 'AED', 'GBP', 'EUR'];
  const currency = String(req.body?.currency || '').toUpperCase();
  if (!allowed.includes(currency)) {
    return res.status(400).json({ error: 'Unsupported currency.' });
  }
  await pool.query('UPDATE users SET preferred_currency = $1 WHERE id = $2', [currency, req.user.id]);
  return res.json({ preferred_currency: currency });
});

export default router;
