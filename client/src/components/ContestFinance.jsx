import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatPrizeMoney } from '../utils/currency.js';
import { FINANCE_COLUMNS, financePeriod, formatFinanceTime, initialFinanceFilter, roomReport } from '../utils/contestFinance.js';

const TRANSACTION_LABELS = {
  TICKET_BUY: 'Ticket purchase',
  TICKET_REFUND: 'Ticket refund',
  PRIZE_WIN: 'Prize payout',
};

const PERIODS = [
  ['all', 'All time'], ['day', 'Day'], ['month', 'Month'], ['year', 'Year'], ['custom', 'Custom range'],
];

export default function ContestFinance({ currency }) {
  const [filter, setFilter] = useState(initialFinanceFilter);
  const period = financePeriod(filter);
  function field(name, label, type, options = {}) {
    return (
      <label className="block min-w-0 text-xs font-bold text-slate-700">
        {label}
        <input
          type={type}
          value={filter[name]}
          onChange={(event) => setFilter({ ...filter, [name]: event.target.value })}
          className="mt-1 block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600"
          {...options}
        />
      </label>
    );
  }

  return (
    <section id="admin-tab-contest-finance" className="space-y-5" aria-label="Contest finance">
      <div className="glass-card space-y-3 rounded-3xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-black text-slate-900">Report period</h2>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
            <i className="fa-solid fa-lock mr-1.5" aria-hidden="true" />Read-only
          </span>
        </div>
        <div role="group" aria-label="Report period" className="flex flex-wrap gap-2">
          {PERIODS.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={filter.mode === mode}
              onClick={() => setFilter({ ...filter, mode })}
              className={`rounded-xl border px-3 py-2 text-xs font-bold ${filter.mode === mode
                ? 'border-emerald-800 bg-emerald-800 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {filter.mode !== 'all' && (
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            {filter.mode === 'day' && field('day', 'Date', 'date')}
            {filter.mode === 'month' && field('month', 'Month and year', 'month', { placeholder: 'YYYY-MM' })}
            {filter.mode === 'year' && field('year', 'Year', 'number', { min: 1001, max: 9999, inputMode: 'numeric' })}
            {filter.mode === 'custom' && <>
              {field('from', 'From', 'datetime-local')}
              {field('through', 'Through (inclusive)', 'datetime-local')}
            </>}
          </div>
        )}
        {period ? (
          <p aria-live="polite" className="text-xs font-semibold text-slate-700">
            {period.label} · IST (UTC+05:30){period.duration && ` · ${period.duration}`}
          </p>
        ) : (
          <p role="alert" className="text-xs text-rose-700">
            {filter.mode === 'custom' ? 'Enter both times in IST. The end must be at or after the start.' : 'Enter a valid date or year.'}
          </p>
        )}
      </div>
      {period && (
        <React.Fragment key={period.query}>
          <RoomTotals query={period.query} currency={currency} />
          <TransactionHistory query={period.query} currency={currency} />
        </React.Fragment>
      )}
    </section>
  );
}

function RoomTotals({ query, currency }) {
  const [report, setReport] = useState(null);
  const [reportError, setReportError] = useState('');
  const money = (amount) => formatPrizeMoney(amount, currency);

  useEffect(() => {
    let active = true;
    let timer;
    async function refresh() {
      try {
        const { rooms } = await api.admin.getContestFinance(query);
        if (!active) return;
        setReport(roomReport(rooms));
        setReportError('');
      } catch (err) {
        if (active) setReportError(err.message);
      } finally {
        if (active) timer = window.setTimeout(refresh, 5000);
      }
    }
    refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  if (reportError) return <p role="alert" className="text-sm text-rose-700">{reportError}</p>;
  if (!report) return <p role="status" className="text-sm text-slate-600">Loading room totals…</p>;

  return (
    <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-7">
        {FINANCE_COLUMNS.map(([, label], index) => (
          <div key={label} className="glass-card rounded-2xl px-3 py-3">
            <dt className="text-xs font-bold text-slate-600">{label}</dt>
            <dd className="mt-1 break-words font-display text-base font-black text-slate-900">{money(report.totals[index])}</dd>
          </div>
        ))}
      </dl>
      <section className="glass-card space-y-3 rounded-3xl p-4" aria-labelledby="room-accounting-heading">
        <h2 id="room-accounting-heading" className="font-display font-black text-slate-900">Room revenue and prizes</h2>
        <p className="text-xs text-slate-600">
          Totals include rooms scheduled to start in this period under the 30% commission rules.
          Older prize payouts are included in transaction history.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="bg-slate-100 text-slate-700">
              <tr>{['Room', 'Scheduled start (IST)', ...FINANCE_COLUMNS.map(([, , label]) => label)].map((label) => (
                <th key={label} scope="col" className="px-3 py-2">{label}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((room) => (
                <tr key={room.id}>
                  <th scope="row" className="px-3 py-2 text-slate-900">
                    {room.title}<span className="block font-normal text-slate-600">{room.room_code} · {room.status}</span>
                  </th>
                  <td className="px-3 py-2 tabular-nums"><time dateTime={room.starts_at}>{formatFinanceTime(room.starts_at)}</time></td>
                  {room.amounts.map((amount, index) => (
                    <td key={index} className="px-3 py-2 tabular-nums">{money(amount)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!report.rows.length && <p className="text-sm text-slate-600">No matching rooms in this period.</p>}
      </section>
    </>
  );
}

function TransactionHistory({ query, currency }) {
  const [transactions, setTransactions] = useState([]);
  const [nextBefore, setNextBefore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const money = (amount) => formatPrizeMoney(amount, currency);

  const loadTransactions = useCallback(async (before) => {
    setLoading(true);
    setError('');
    try {
      const result = await api.admin.getRoomTransactions(query, before);
      setTransactions((current) => before ? [...current, ...result.transactions] : result.transactions);
      setNextBefore(result.next_before);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { loadTransactions(); }, [loadTransactions]);

  return (
    <section className="glass-card space-y-3 rounded-3xl p-4" aria-labelledby="room-history-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="room-history-heading" className="font-display font-black text-slate-900">Ticket transactions and payouts</h2>
        <button type="button" disabled={loading} onClick={() => loadTransactions()} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold disabled:opacity-50">Refresh History</button>
      </div>
      <p className="text-xs text-slate-600">Filtered by the time each transaction was recorded in IST, regardless of the room’s scheduled start.</p>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!loading && !error && transactions.length === 0 && <p className="text-sm text-slate-600">No ticket transactions in this period.</p>}
      <ul className="divide-y divide-slate-100">
        {transactions.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
            <div>
              <p className="font-bold text-slate-900">{TRANSACTION_LABELS[entry.txn_type]} · {entry.full_name}</p>
              <p className="text-slate-600">{entry.room_code || entry.reference_code} · <time dateTime={entry.created_at}>{formatFinanceTime(entry.created_at)} IST</time></p>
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
  );
}
