import express from 'express';
import { pool, withTransaction } from '../db/pool.js';
import { requirePlayerAuth } from '../middleware/auth.js';
import { getActiveMerchants, isUsdtMerchant } from '../services/paymentMerchants.js';
import {
  createUsdtQuote,
  getUpiEligibility,
  getWithdrawalAmountError,
  getWithdrawalMethodError,
  readUsdtQuote,
  UPI_LIMIT_MESSAGE,
  UPI_WAIT_MESSAGE,
  UPI_WITHDRAWAL_LIMIT,
} from '../services/withdrawals.js';

const router = express.Router();

function readWithdrawalAmount(value) {
  return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
}

/**
 * GET /api/wallet
 * Return wallet balances, active UPI/USDT deposit destinations, and transaction history.
 */
router.get('/', requirePlayerAuth, async (req, res) => {
  try {
    const [txnsRes, merchantsRes, settingsRes] = await Promise.all([
      pool.query(
        `SELECT id, txn_type, rail, amount, reference_code, destination, status, admin_note, created_at, usdt_quote
         FROM wallet_transactions
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [req.user.id]
      ),
      pool.query(
        `SELECT id, provider, merchant_name, upi_or_address, is_active
         FROM payment_merchants
         ORDER BY id ASC`
      ),
      pool.query(`SELECT value FROM site_settings WHERE key = 'payment_config'`),
    ]);

    const paymentCfg = settingsRes.rows[0]?.value || {};
    const { upi: upiMerchant, usdt: usdtMerchant } = getActiveMerchants(merchantsRes.rows, paymentCfg);
    const legacyUsdtAddress = merchantsRes.rows.some(isUsdtMerchant) ? null : paymentCfg.usdt_bep20_address;

    return res.json({
      balances: {
        deposit_balance: Number(req.user.deposit_balance),
        winning_balance: Number(req.user.winning_balance),
      },
      active_upi_merchant: upiMerchant,
      active_usdt_address: usdtMerchant?.upi_or_address || legacyUsdtAddress || null,
      upi_withdrawal: {
        ...getUpiEligibility(req.user.created_at),
        limit_inr: UPI_WITHDRAWAL_LIMIT,
        limit_message: UPI_LIMIT_MESSAGE,
      },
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
 * POST /api/wallet/withdraw/quote
 */
router.post('/withdraw/quote', requirePlayerAuth, async (req, res) => {
  const amount = readWithdrawalAmount(req.body?.amount);
  const error = getWithdrawalAmountError(amount);
  if (error) return res.status(400).json({ error });

  try {
    const quote = await createUsdtQuote(req.user.id, amount);
    if (!quote) {
      return res.status(400).json({ error: 'Increase the withdrawal amount to cover the USDT transaction fee.' });
    }
    return res.json({ quote });
  } catch (err) {
    console.error('USDT quote error:', err);
    return res.status(503).json({ error: 'The USDT conversion rate is temporarily unavailable. Please try again.' });
  }
});

/**
 * POST /api/wallet/withdraw
 * Atomically hold winning balance and create a withdrawal request.
 */
router.post('/withdraw', requirePlayerAuth, async (req, res) => {
  try {
    const amount = readWithdrawalAmount(req.body?.amount);
    const rail = String(req.body?.rail || 'UPI').toUpperCase();
    const destination = String(req.body?.destination || '').trim();

    if (!['UPI', 'USDT_BEP20', 'BANK'].includes(rail)) {
      return res.status(400).json({ error: 'Invalid withdrawal method.' });
    }
    const methodError = Number.isFinite(amount) && getWithdrawalMethodError(rail, amount);
    const amountError = methodError || getWithdrawalAmountError(amount);
    if (amountError) return res.status(400).json({ error: amountError });

    if (rail === 'UPI') {
      const eligibility = getUpiEligibility(req.user.created_at);
      if (!eligibility.eligible) {
        return res.status(403).json({ error: UPI_WAIT_MESSAGE, upi_eligibility: eligibility });
      }
    }
    if (destination.length < 5) {
      return res.status(400).json({ error: 'Enter a valid UPI ID, BEP20 address, or bank details.' });
    }

    const quote = rail === 'USDT_BEP20' ? readUsdtQuote(req.body?.quote_token, req.user.id, amount) : null;
    if (rail === 'USDT_BEP20' && !quote) {
      return res.status(409).json({ error: 'Get a new USDT quote for this withdrawal amount and review it before submitting.' });
    }

    const result = await withTransaction(async (client) => {
      const userRes = await client.query(
        'SELECT deposit_balance, winning_balance FROM users WHERE id = $1 FOR UPDATE',
        [req.user.id]
      );
      if (quote) {
        const used = await client.query(
          `SELECT 1 FROM wallet_transactions WHERE usdt_quote IS NOT NULL AND usdt_quote->>'id' = $1`,
          [quote.id]
        );
        if (used.rowCount > 0) {
          const err = new Error('This USDT quote has already been used. Check your withdrawal history.');
          err.status = 409;
          throw err;
        }
      }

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
        `INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, destination, status, admin_note, usdt_quote)
         VALUES ($1, 'WITHDRAWAL', $2, $3, $4, 'PENDING', 'Awaiting finance approval', $5)
         RETURNING *`,
        [req.user.id, rail, amount, destination, quote]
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
      message: 'Withdrawal request submitted for finance approval.',
      ...result,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Withdraw error:', err);
    return res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

export default router;
