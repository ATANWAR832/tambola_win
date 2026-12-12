import React from 'react';
import { formatPrizeMoney } from '../utils/currency.js';

export default function RoomPrizeBreakdown({ room, claims, currency, claimsClosed }) {
  const money = (amount) => formatPrizeMoney(amount, currency);
  const paidPaise = claims.reduce((sum, claim) => sum + Math.round(Number(claim.payout_amount) * 100), 0);
  const paid = paidPaise / 100;
  const remaining = Math.max(0, Math.round(room.prize_pool * 100) - paidPaise) / 100;
  const cancelled = room.status === 'CANCELLED';
  const metrics = [
    ['Ticket price', money(room.ticket_price)],
    ['Tickets sold', room.tickets_sold],
    ['Total collection', room.dynamic_prizes ? money(room.total_collection) : 'Unavailable'],
    ['Prize pool', money(room.prize_pool)],
    ['Prizes paid', money(paid)],
    [cancelled ? 'Refunded' : claimsClosed ? 'Unclaimed' : 'Available', money(cancelled ? room.refunded_amount : remaining)],
  ];

  return (
    <section aria-labelledby="room-prizes-heading" className="glass-card space-y-4 rounded-3xl p-4 sm:p-6">
      <div>
        <h3 id="room-prizes-heading" className="font-display text-lg font-black text-slate-900">Prize breakdown</h3>
        {(room.dynamic_prizes || cancelled) && (
          <p className="mt-1 text-xs text-slate-600">
            {cancelled ? 'The draw was cancelled. All ticket payments were refunded to player wallets.'
              : room.finalized_at ? 'Prize amounts are final. The first valid claim processed by the server wins each pattern.'
              : 'Prize amounts grow as tickets sell and lock when the draw starts.'}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-emerald-50 px-3 py-2">
            <dt className="text-xs font-semibold text-emerald-900">{label}</dt>
            <dd className="break-words text-sm font-black text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {room.prizes_config.map((prize) => {
          const winners = claims.filter((claim) => claim.prize_key === prize.key);
          const full = winners.length >= prize.max_winners;
          const waitingForFirst = prize.key === 'SECOND_FULL_HOUSE' && !claims.some((claim) => claim.prize_key === 'FULL_HOUSE');
          const status = cancelled ? 'Refunded' : full ? 'Claimed' : claimsClosed ? 'Unclaimed'
            : room.status === 'UPCOMING' ? 'Projected' : !prize.payout_per_winner ? 'Unfunded'
              : waitingForFirst ? 'After 1st Full House' : 'Available';

          return (
            <li key={prize.key} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-1">
                <h4 className="text-xs font-black text-slate-900">{prize.label}</h4>
                <span className={full ? 'text-xs font-bold text-emerald-700' : 'text-xs font-semibold text-slate-600'}>{status}</span>
              </div>
              <p className="mt-1 text-sm font-black text-slate-900">
                {money(prize.payout_per_winner)}
                {prize.percentage != null && <span className="ml-2 text-xs font-semibold text-slate-600">{prize.percentage}% of sales</span>}
              </p>
              {winners.map((winner) => (
                <p key={winner.id} className="mt-1 break-words text-xs text-slate-700">{winner.winner_name} · {winner.ticket_code}</p>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
