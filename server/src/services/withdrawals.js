import { randomUUID } from 'node:crypto';
import { signToken, verifyToken } from '../utils/crypto.js';

export const UPI_WITHDRAWAL_LIMIT = 10_000;
export const UPI_LIMIT_MESSAGE =
  'UPI withdrawals are limited to ₹10,000. For amounts exceeding ₹10,000, please select USDT as your withdrawal method.';
export const UPI_WAIT_MESSAGE = 'UPI withdrawals unlock 24 hours after account creation.';

const UPI_WAIT_MS = 24 * 60 * 60 * 1000;
const QUOTE_LIFETIME_SECONDS = 120;
const TICKER_CACHE_MS = 30_000;
const MAX_TICKER_AGE_MS = 120_000;
const RATE_SCALE = 10_000_000_000n;
const USDT_SCALE = 1_000_000n;
const PAISE_PER_RUPEE = 100n;
const TICKER_URL = 'https://api.coindcx.com/exchange/ticker';
let cachedTicker;
let tickerRequest;

export function getUpiEligibility(createdAt, now = Date.now()) {
  const eligibleAt = new Date(createdAt).getTime() + UPI_WAIT_MS;
  const remainingMs = Math.max(0, eligibleAt - now);
  return {
    eligible: remainingMs === 0,
    eligible_at: new Date(eligibleAt).toISOString(),
    remaining_ms: remainingMs,
  };
}

export function getWithdrawalMethodError(rail, amount) {
  if (amount <= UPI_WITHDRAWAL_LIMIT || rail === 'USDT_BEP20') return null;
  return rail === 'UPI' ? UPI_LIMIT_MESSAGE : 'For amounts exceeding ₹10,000, please select USDT.';
}

export function getWithdrawalAmountError(amount) {
  if (!Number.isFinite(amount) || amount < 100) return 'Minimum withdrawal is ₹100.';
  if (amount > 999_999_999_999.99) return 'Withdrawal amount is too large.';
  if (Number(amount.toFixed(2)) !== amount) return 'Enter a withdrawal amount with up to two decimal places.';
  return null;
}

function formatUsdt(units) {
  const fraction = String(units % USDT_SCALE).padStart(6, '0');
  return `${units / USDT_SCALE}.${fraction}`;
}

async function fetchUsdtTicker() {
  const response = await fetch(TICKER_URL, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`USDT ticker returned HTTP ${response.status}.`);

  const tickers = await response.json();
  const ticker = tickers.find((entry) => entry.market === 'USDTINR');
  const rate = Number(ticker?.last_price);
  const rawTime = Number(ticker?.timestamp);
  // The ticker can return Unix seconds as well as milliseconds.
  const timestamp = rawTime < 1e12 ? rawTime * 1000 : rawTime;
  const now = Date.now();
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(timestamp)
      || timestamp > now + TICKER_CACHE_MS || now - timestamp >= MAX_TICKER_AGE_MS) {
    throw new Error('USDT ticker returned an invalid or stale price.');
  }

  cachedTicker = {
    rate,
    updatedAt: new Date(timestamp).toISOString(),
    expiresAt: Math.min(now + TICKER_CACHE_MS, timestamp + MAX_TICKER_AGE_MS),
  };
  return cachedTicker;
}

async function getUsdtTicker() {
  if (cachedTicker?.expiresAt > Date.now()) return cachedTicker;

  tickerRequest ??= fetchUsdtTicker().finally(() => {
    tickerRequest = null;
  });
  return tickerRequest;
}

export async function createUsdtQuote(userId, amount) {
  const ticker = await getUsdtTicker();
  const fee = Number(process.env.USDT_WITHDRAWAL_FEE || 0);
  const feeUnits = Math.round(fee * Number(USDT_SCALE));
  const rateUnits = Math.round(ticker.rate * Number(RATE_SCALE));
  if (!Number.isSafeInteger(feeUnits) || fee < 0 || Number(fee.toFixed(6)) !== fee
      || !Number.isSafeInteger(rateUnits) || rateUnits <= 0) {
    throw new Error('Invalid USDT withdrawal fee or conversion rate.');
  }

  const amountPaise = BigInt(Math.round(amount * Number(PAISE_PER_RUPEE)));
  const rate = BigInt(rateUnits);
  const numerator = amountPaise * USDT_SCALE * RATE_SCALE / PAISE_PER_RUPEE;
  const grossUnits = (numerator + rate / 2n) / rate;
  const netUnits = grossUnits - BigInt(feeUnits);
  if (netUnits <= 0n) return null;

  const quote = {
    id: randomUUID(),
    amount_inr: amount,
    inr_per_usdt: ticker.rate,
    gross_usdt: formatUsdt(grossUnits),
    fee_usdt: formatUsdt(BigInt(feeUnits)),
    net_usdt: formatUsdt(netUnits),
    rate_updated_at: ticker.updatedAt,
  };
  return {
    ...quote,
    expires_in_seconds: QUOTE_LIFETIME_SECONDS,
    token: signToken({ type: 'usdt_withdrawal', userId, quote }, QUOTE_LIFETIME_SECONDS),
  };
}

export function readUsdtQuote(token, userId, amount) {
  try {
    const payload = verifyToken(token);
    if (payload.type !== 'usdt_withdrawal' || payload.userId !== userId
        || payload.quote?.amount_inr !== amount) return null;
    return payload.quote;
  } catch {
    return null;
  }
}
