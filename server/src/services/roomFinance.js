import { minimumTicketsToStart } from '../utils/tambola.js';

const PRIZES = [
  ['FULL_HOUSE', '1st Full House', 20],
  ['SECOND_FULL_HOUSE', '2nd Full House', 12],
  ['TOP_LINE', 'Top Line', 7],
  ['MIDDLE_LINE', 'Middle Line', 7],
  ['BOTTOM_LINE', 'Bottom Line', 7],
  ['FOUR_CORNERS', 'Four Corners', 6],
  ['EARLY_FIVE', 'Early Five', 5],
  ['LUCKY_STAR', 'Lucky Star', 6],
];

export const REFERRAL_COMMISSION_PERCENT = 5;

export const toPaise = (amount) => Math.round(Number(amount) * 100);

/**
 * Compute the referrer's 5% commission in integer paise using half-up rounding.
 */
export function calculateReferralCommissionPaise(totalCostPaise) {
  const cost = Number(totalCostPaise);
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  return Math.floor((cost * REFERRAL_COMMISSION_PERCENT + 50) / 100);
}

export function calculateRoomFinance(ticketPrice, ticketsSold) {
  const collection = toPaise(ticketPrice) * ticketsSold;
  const commission = Math.floor((collection * 30 + 50) / 100);
  const pool = collection - commission;
  const shares = PRIZES.map(([key, label, percentage]) => {
    const numerator = collection * percentage;
    return { key, label, percentage, amount: Math.floor(numerator / 100), remainder: numerator % 100 };
  });
  const undistributed = pool - shares.reduce((sum, prize) => sum + prize.amount, 0);
  // Assign leftover paise to the largest fractional shares. Ties use the listed pattern order.
  const ranked = [...shares].sort((a, b) => b.remainder - a.remainder);
  for (const prize of ranked.slice(0, undistributed)) prize.amount += 1;

  return {
    total_collection: collection / 100,
    merchant_commission: commission / 100,
    prize_pool: pool / 100,
    prizes_config: shares.map(({ key, label, percentage, amount }) => ({
      key, label, percentage, payout_per_winner: amount / 100, max_winners: 1,
    })),
  };
}

export function roomFinanceSummary(room, paid = room.prizes_paid || 0) {
  const remaining = Math.max(0, toPaise(room.prize_pool) - toPaise(paid)) / 100;
  return {
    dynamic_prizes: room.dynamic_prizes,
    total_collection: room.dynamic_prizes ? Number(room.total_collection) : null,
    merchant_commission: room.dynamic_prizes ? Number(room.merchant_commission) : null,
    refunded_amount: Number(room.refunded_amount),
    prize_pool: Number(room.prize_pool),
    prizes_paid: Number(paid),
    pending_prizes: ['COMPLETED', 'CANCELLED'].includes(room.status) ? 0 : remaining,
    unclaimed_prizes: room.status === 'COMPLETED' ? remaining : 0,
    finalized_at: room.finalized_at,
    claims_close_at: room.claims_close_at,
    min_tickets_to_start: minimumTicketsToStart(room.max_tickets),
    sales_open: room.dynamic_prizes && room.status === 'UPCOMING' && room.starts_at.getTime() > Date.now(),
  };
}

// The caller must hold the room row lock. A refund is linked to each original debit.
export async function cancelRoom(client, room) {
  const claims = await client.query('SELECT 1 FROM prize_claims WHERE room_id = $1 LIMIT 1', [room.id]);
  if (claims.rowCount) {
    throw Object.assign(new Error('This draw has paid prizes and cannot be cancelled.'), { status: 409 });
  }
  // Older purchases identify the room by code and may predate wallet splits.
  const { rows: debits } = await client.query(
    `SELECT id, user_id, amount, deposit_amount, winning_amount FROM wallet_transactions
     WHERE txn_type = 'TICKET_BUY' AND status = 'COMPLETED'
       AND (room_id = $1 OR (room_id IS NULL AND reference_code = $2))`,
    [room.id, room.dynamic_prizes ? null : room.room_code]
  );
  const { rows: owners } = await client.query(
    'SELECT user_id, COUNT(*)::int AS quantity FROM tickets WHERE room_id = $1 GROUP BY user_id',
    [room.id]
  );
  const owed = new Map(owners.map(({ user_id, quantity }) => [user_id, quantity * toPaise(room.ticket_price)]));
  let total = 0;
  for (const debit of debits) {
    const amount = toPaise(debit.amount);
    const deposit = toPaise(debit.deposit_amount ?? debit.amount);
    const winnings = toPaise(debit.winning_amount ?? 0);
    if (deposit < 0 || winnings < 0 || deposit + winnings !== amount) {
      throw Object.assign(new Error('Invalid wallet split for a ticket purchase.'), { status: 409 });
    }
    total += amount;
    owed.set(debit.user_id, (owed.get(debit.user_id) || 0) - amount);
  }
  if ([...owed.values()].some((amount) => amount !== 0) || total !== room.tickets_sold * toPaise(room.ticket_price)
    || (room.dynamic_prizes && total !== toPaise(room.total_collection))) {
    throw Object.assign(new Error('Purchase records do not match the room tickets.'), { status: 409 });
  }
  // Two rooms may refund the same users at once. Lock wallets in user ID order.
  await client.query(
    'SELECT id FROM users WHERE id = ANY($1::int[]) ORDER BY id FOR NO KEY UPDATE',
    [[...owed.keys()]]
  );
  await client.query(
    `WITH refunds AS (
       INSERT INTO wallet_transactions (user_id, room_id, txn_type, amount, reference_code, status,
                                        deposit_amount, winning_amount, merchant_commission, refunded_transaction_id)
       SELECT user_id, $1, 'TICKET_REFUND', amount, reference_code, 'COMPLETED',
              COALESCE(deposit_amount, amount), COALESCE(winning_amount, 0), merchant_commission, id
       FROM wallet_transactions
       WHERE id = ANY($2::int[])
       ON CONFLICT (refunded_transaction_id) DO NOTHING
       RETURNING user_id, deposit_amount, winning_amount
     ), totals AS (
       SELECT user_id, SUM(deposit_amount) AS deposit, SUM(winning_amount) AS winning
       FROM refunds GROUP BY user_id
     )
     UPDATE users u SET deposit_balance = u.deposit_balance + totals.deposit,
                        winning_balance = u.winning_balance + totals.winning
     FROM totals WHERE u.id = totals.user_id`,
    [room.id, debits.map((debit) => debit.id)]
  );
  const { prizes_config } = calculateRoomFinance(room.ticket_price, 0);
  const { rows: [cancelled] } = await client.query(
    `UPDATE contest_rooms SET status = 'CANCELLED', refunded_amount = $3,
                              merchant_commission = 0, prize_pool = 0, prizes_config = $2::jsonb,
                              finalized_at = COALESCE(finalized_at, NOW()), claims_close_at = NULL
     WHERE id = $1 RETURNING *`,
    [room.id, JSON.stringify(prizes_config), total / 100]
  );
  return cancelled;
}
