import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatPrizeMoney } from '../utils/currency.js';

const TRANSACTION_LABELS = {
  TICKET_BUY: 'Ticket purchase',
  TICKET_REFUND: 'Ticket refund',
  PRIZE_WIN: 'Prize payout',
};

export default function ContestFinance({ stats, rooms, currency }) {
  const [transactions, setTransactions] = useState([]);
  const [nextBefore, setNextBefore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const money = (amount) => formatPrizeMoney(amount, currency);
  const metrics = [
    ['Ticket collection', stats.total_ticket_collection],
    ['Merchant commission', stats.total_merchant_commission],
    ['Prize pool', stats.total_prize_pool],
    ['Prizes distributed', stats.total_prizes_distributed],
    ['Pending prizes', stats.total_pending_prizes],
    ['Unclaimed at close', stats.total_unclaimed_prizes],
    ['Ticket refunds', stats.total_ticket_refunds],
  ];

  const loadTransactions = useCallback(async (before) => {
    setLoading(true);
    setError('');
    try {
      const result = await api.admin.getRoomTransactions(before);
      setTransactions((current) => before ? [...current, ...result.transactions] : result.transactions);
      setNextBefore(result.next_before);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadTransactions(); }, [loadTransactions]);

  return (
    <section className="space-y-5" aria-label="Contest finance">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-7">
        {metrics.map(([label, value]) => (
          <div key={label} className="glass-card rounded-2xl px-3 py-3">
            <dt className="text-xs font-bold text-slate-600">{label}</dt>
            <dd className="mt-1 break-words font-display text-base font-black text-slate-900">{money(value ?? 0)}</dd>
          </div>
        ))}
      </dl>
      <section className="glass-card space-y-3 rounded-3xl p-4" aria-labelledby="room-accounting-heading">
        <h2 id="room-accounting-heading" className="font-display font-black text-slate-900">Room revenue and prizes</h2>
        <p className="text-xs text-slate-600">Totals cover rooms using the 30% merchant commission. Legacy prize payouts remain in transaction history.</p>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="bg-slate-100 text-slate-700">
              <tr>{['Room', 'Collection', 'Commission', 'Prize pool', 'Paid', 'Pending', 'Unclaimed', 'Refunded'].map((label) => (
                <th key={label} scope="col" className="px-3 py-2">{label}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.filter((room) => room.dynamic_prizes).map((room) => (
                <tr key={room.id}>
                  <th scope="row" className="px-3 py-2 text-slate-900">
                    {room.title}<span className="block font-normal text-slate-600">{room.room_code} · {room.status}</span>
                  </th>
                  {[room.total_collection, room.merchant_commission, room.prize_pool, room.prizes_paid,
                    room.pending_prizes, room.unclaimed_prizes, room.refunded_amount].map((amount, index) => (
                    <td key={index} className="px-3 py-2 tabular-nums">{money(amount)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rooms.some((room) => room.dynamic_prizes) && <p className="text-sm text-slate-600">No rooms use the current prize rules yet.</p>}
      </section>
      <section className="glass-card space-y-3 rounded-3xl p-4" aria-labelledby="room-history-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="room-history-heading" className="font-display font-black text-slate-900">Ticket transactions and payouts</h2>
          <button type="button" disabled={loading} onClick={() => loadTransactions()} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold disabled:opacity-50">Refresh History</button>
        </div>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {!loading && !error && transactions.length === 0 && <p className="text-sm text-slate-600">No ticket transactions yet.</p>}
        <ul className="divide-y divide-slate-100">
          {transactions.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
              <div>
                <p className="font-bold text-slate-900">{TRANSACTION_LABELS[entry.txn_type]} · {entry.full_name}</p>
                <p className="text-slate-600">{entry.room_code || entry.reference_code} · {new Date(entry.created_at).toLocaleString()}</p>
              </div>
              <div className="text-right">
                <p className="font-bold text-slate-900">{money(entry.amount)}</p>
                {entry.merchant_commission !== null && <p className="text-slate-600">
                  {entry.txn_type === 'TICKET_REFUND' ? 'Commission reversed' : 'Commission'} {money(entry.merchant_commission)}
                </p>}
              </div>
            </li>
          ))}
        </ul>
        {nextBefore && <button type="button" disabled={loading} onClick={() => loadTransactions(nextBefore)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold disabled:opacity-50">Load Older Transactions</button>}
        {loading && <p role="status" className="text-xs text-slate-600">Loading transactions…</p>}
      </section>
    </section>
  );
}
