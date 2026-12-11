import express from 'express';
import { pool, withTransaction } from '../db/pool.js';
import { requirePlayerAuth } from '../middleware/auth.js';

const router = express.Router();

/**
 * GET /api/wallet
 * Return wallet balances, active UPI/USDT deposit destinations, and transaction history.
 */
router.get('/', requirePlayerAuth, async (req, res) => {
  try {
    const [txnsRes, merchantsRes, settingsRes] = await Promise.all([
      pool.query(
        `SELECT id, txn_type, rail, amount, reference_code, destination, status, admin_note, created_at
         FROM wallet_transactions
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [req.user.id]
      ),
      pool.query(
        `SELECT id, provider, merchant_name, upi_or_address, is_active
         FROM payment_merchants
         WHERE is_active = TRUE
         ORDER BY id ASC`
      ),
      pool.query(`SELECT value FROM site_settings WHERE key = 'payment_config'`),
    ]);

    const upiMerchant = merchantsRes.rows.find((m) => m.provider !== 'USDT_BEP20') || null;
    const usdtMerchant = merchantsRes.rows.find((m) => m.provider === 'USDT_BEP20') || null;
    const paymentCfg = settingsRes.rows[0]?.value || {};

    return res.json({
      balances: {
        deposit_balance: Number(req.user.deposit_balance),
        winning_balance: Number(req.user.winning_balance),
      },
      active_upi_merchant: upiMerchant || {
        provider: 'Paytm Primary Merchant',
        merchant_name: 'TambolaWinPro',
        upi_or_address: 'tambolawin@paytm',
      },
      active_usdt_address:
        usdtMerchant?.upi_or_address ||
        paymentCfg.usdt_bep20_address ||
        '0x8CBDf6ea9C8E0c04Be895ff298B9c9dC8b9A6021',
      transactions: txnsRes.rows.map((t) => ({
        ...t,
        amount: Number(t.amount),
      })),
    });
  } catch (err) {
    console.error('Get wallet error:', err);
    return res.status(500).json({ error: 'Failed to load wallet.' });
  }
});

/**
 * POST /api/wallet/deposit
 * Submit a deposit request with UPI UTR or USDT TxHash for verification.
 */
router.post('/deposit', requirePlayerAuth, async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    const rail = String(req.body?.rail || 'UPI').toUpperCase();
    const referenceCode = String(req.body?.reference_code || '').trim();

    if (!['UPI', 'USDT_BEP20'].includes(rail)) {
      return res.status(400).json({ error: 'Invalid deposit rail.' });
    }
    if (!Number.isFinite(amount) || amount < 50 || amount > 500000) {
      return res.status(400).json({ error: 'Deposit amount must be between ₹50 and ₹5,00,000.' });
    }
    if (referenceCode.length < 6) {
      return res.status(400).json({ error: 'Valid UTR / Transaction Hash (min 6 chars) is required.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, status, admin_note)
       VALUES ($1, 'DEPOSIT', $2, $3, $4, 'PENDING', 'Awaiting finance verification')
       RETURNING *`,
      [req.user.id, rail, amount, referenceCode]
    );

    return res.status(201).json({
      message: 'Deposit submitted! Pending admin verification.',
      transaction: { ...rows[0], amount: Number(rows[0].amount) },
    });
  } catch (err) {
    console.error('Deposit error:', err);
    return res.status(500).json({ error: 'Failed to submit deposit request.' });
  }
});

/**
 * POST /api/wallet/withdraw
 * Atomically hold winning balance and create a withdrawal request.
 */
router.post('/withdraw', requirePlayerAuth, async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    const rail = String(req.body?.rail || 'UPI').toUpperCase();
    const destination = String(req.body?.destination || '').trim();

    if (!['UPI', 'USDT_BEP20', 'BANK'].includes(rail)) {
      return res.status(400).json({ error: 'Invalid withdrawal method.' });
    }
    if (!Number.isFinite(amount) || amount < 100) {
      return res.status(400).json({ error: 'Minimum withdrawal is ₹100.' });
    }
    if (destination.length < 5) {
      return res.status(400).json({ error: 'Enter a valid UPI ID, BEP20 address, or bank details.' });
    }

    const result = await withTransaction(async (client) => {
      const userRes = await client.query(
        'SELECT deposit_balance, winning_balance FROM users WHERE id = $1 FOR UPDATE',
        [req.user.id]
      );
      const winningBal = Number(userRes.rows[0].winning_balance);
      if (winningBal < amount) {
        const err = new Error(`Insufficient winning balance. Available: ₹${winningBal.toFixed(2)}`);
        err.status = 400;
        throw err;
      }

      const updatedUser = await client.query(
        `UPDATE users
         SET winning_balance = winning_balance - $1
         WHERE id = $2
         RETURNING deposit_balance, winning_balance`,
        [amount, req.user.id]
      );

      const txnRes = await client.query(
        `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, destination, status, admin_note)
         VALUES ($1, 'WITHDRAWAL', $2, $3, $4, 'PENDING', '24h payout queue')
         RETURNING *`,
        [req.user.id, rail, amount, destination]
      );

      return {
        transaction: { ...txnRes.rows[0], amount: Number(txnRes.rows[0].amount) },
        balances: {
          deposit_balance: Number(updatedUser.rows[0].deposit_balance),
          winning_balance: Number(updatedUser.rows[0].winning_balance),
        },
      };
    });

    return res.status(201).json({
      message: 'Withdrawal request queued for 24h guaranteed payout.',
      ...result,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Withdraw error:', err);
    return res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

export default router;
