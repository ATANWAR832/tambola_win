import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatMoney, formatPrizeMoney } from '../utils/currency.js';

const TIER_STYLES = {
  STARTER: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SILVER: 'bg-slate-100 text-slate-800 border-slate-300',
  GOLD: 'bg-amber-100 text-amber-800 border-amber-300',
  DIAMOND: 'bg-cyan-100 text-cyan-800 border-cyan-300',
  MEGA_JACKPOT: 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 border-amber-300',
};

const POOL_PRICES = [10, 30, 50, 100, 200, 300, 400, 500, 1000];
const WINNING_PATTERNS = [
  { name: '1st Full House', detail: 'Complete all 15 numbers to claim the first Full House prize.', style: 'border-amber-200 bg-amber-50 text-amber-900' },
  { name: '2nd Full House', detail: 'A second player completes all 15 numbers after the first Full House is claimed.', style: 'border-amber-200 bg-amber-50 text-amber-900' },
  { name: 'Top Line', detail: 'Complete all five numbers on the top row.', style: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
  { name: 'Middle Line', detail: 'Complete all five numbers on the middle row.', style: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
  { name: 'Bottom Line', detail: 'Complete all five numbers on the bottom row.', style: 'border-teal-200 bg-teal-50 text-teal-900' },
  { name: 'Four Corners', detail: 'Mark the first and last numbers on both the top and bottom rows.', style: 'border-teal-200 bg-teal-50 text-teal-900' },
  { name: 'Early Five', detail: 'Mark any five called numbers on a single ticket.', style: 'border-sky-200 bg-sky-50 text-sky-900' },
  { name: 'Lucky Star', detail: 'Mark all four corners and the middle number on the middle row.', style: 'border-violet-200 bg-violet-50 text-violet-900' },
];

function formatCountdown(startsAtIso, nowMs) {
  const diffSec = Math.max(0, Math.floor((new Date(startsAtIso).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function LobbyView({
  rooms,
  currency,
  onEnterRoom,
  onRefreshRooms,
  onUpdateBalances,
  onOpenWallet,
  addToast,
}) {
  const [showPromo, setShowPromo] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterPrice, setFilterPrice] = useState(null);
  const [buyQtyByRoom, setBuyQtyByRoom] = useState({});
  const [buyingRoomId, setBuyingRoomId] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(onRefreshRooms, 10_000);
    return () => window.clearInterval(timer);
  }, [onRefreshRooms]);

  const roomPrices = [...new Set([...POOL_PRICES, ...rooms.map((room) => room.ticket_price)])].sort((a, b) => a - b);
  const filteredRooms = rooms.filter((room) => (
    (filterPrice === null || room.ticket_price === filterPrice)
    && (filterStatus === 'ALL' || room.status === filterStatus)
  ));

  async function handleBuyTickets(room) {
    const qty = buyQtyByRoom[room.id] || 1;
    setBuyingRoomId(room.id);
    try {
      const res = await api.rooms.buy(room.id, qty);
      onUpdateBalances(res.balances);
      addToast(`Purchased ${qty} ticket(s) for ${room.title}!`, 'success');
      await onRefreshRooms();
      onEnterRoom(room.id);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBuyingRoomId(null);
    }
  }

  return (
    <section id="view-player-lobby" className="space-y-6">
      {showPromo && (
        <aside
          id="usdt-promo-popup"
          aria-labelledby="usdt-promo-heading"
          className="rounded-[1.65rem] border border-amber-200 bg-gradient-to-r from-amber-50 via-white to-emerald-50 p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-300 text-amber-950 flex items-center justify-center text-2xl font-display font-black shrink-0" aria-hidden="true">
              ₮
            </div>
            <div>
              <h2 id="usdt-promo-heading" className="font-display font-black text-lg sm:text-xl leading-tight text-emerald-950">
                Deposit or withdraw with USDT (BEP20)
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                View your deposit address or get a live USDT withdrawal quote in the wallet.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenWallet('deposit', 'USDT_BEP20')}
              className="px-4 py-2.5 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-white font-display font-extrabold text-sm transition"
            >
              Open USDT Wallet
            </button>
            <button
              type="button"
              onClick={() => setShowPromo(false)}
              className="w-9 h-9 rounded-xl bg-white border border-amber-200 hover:bg-amber-50 text-amber-950 text-sm font-bold flex items-center justify-center"
              aria-label="Dismiss USDT banner"
            >
              ✕
            </button>
          </div>
        </aside>
      )}

      <div className="rounded-[1.8rem] border-l-4 border-amber-300 bg-gradient-to-br from-[#063b35] via-[#10534d] to-[#174c45] px-5 py-7 sm:px-8 sm:py-9 text-white shadow-lg shadow-emerald-950/10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-2 max-w-3xl">
          <p className="text-xs font-extrabold uppercase tracking-widest text-amber-200">90-ball Tambola</p>
          <h1 className="font-display font-black text-3xl sm:text-4xl tracking-tight leading-tight">
            Choose your ticket pool
          </h1>
          <p className="text-sm sm:text-base text-emerald-50">
            Join scheduled live draws with auto-marked tickets. Each pool holds up to 600 tickets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenWallet('deposit')}
            className="rounded-xl bg-amber-300 px-4 py-3 text-sm font-display font-extrabold text-emerald-950 hover:bg-amber-200"
          >
            Add Money
          </button>
          <button
            type="button"
            onClick={() => onOpenWallet('withdraw')}
            className="rounded-xl border border-white/45 bg-white/10 px-4 py-3 text-sm font-display font-extrabold text-white hover:bg-white/20"
          >
            Withdraw Winnings
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <div role="group" aria-label="Ticket price" className="flex items-center flex-wrap gap-2">
          {[null, ...roomPrices].map((price) => (
            <button
              key={price ?? 'all'}
              type="button"
              onClick={() => setFilterPrice(price)}
              aria-pressed={filterPrice === price}
              className={`rounded-xl border px-3.5 py-2 text-sm font-display font-extrabold transition ${
                filterPrice === price
                  ? 'border-emerald-800 bg-emerald-800 text-white'
                  : 'border-emerald-200 bg-white text-slate-800 hover:bg-emerald-50'
              }`}
            >
              {price === null ? 'All Pools' : `${formatMoney(price, 'INR', price % 1 === 0 ? 0 : 2)} Pool`}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Contest status" className="flex items-center gap-1.5 flex-wrap">
          {['ALL', 'LIVE', 'UPCOMING', 'COMPLETED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              aria-pressed={filterStatus === st}
              className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold transition ${
                filterStatus === st
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white border border-emerald-200 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {st === 'ALL' ? 'All statuses' : st[0] + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Contest Rooms Grid */}
      <div id="contest-rooms-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredRooms.map((room) => {
          const fillPct = Math.min(100, Math.round((room.tickets_sold / room.max_tickets) * 100));
          const qty = buyQtyByRoom[room.id] || 1;
          const totalCost = room.ticket_price * qty;

          return (
            <div
              key={room.id}
              className="glass-card rounded-3xl p-5 flex flex-col justify-between gap-4 hover:shadow-xl transition"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        room.status === 'LIVE'
                          ? 'bg-emerald-600 text-white live-pulse'
                          : room.status === 'UPCOMING'
                            ? 'bg-amber-100 text-amber-800'
                            : room.status === 'PAUSED'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {room.status}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-slate-500">
                      {room.room_code}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${
                      TIER_STYLES[room.tier] || TIER_STYLES.SILVER
                    }`}
                  >
                    {room.tier.replace('_', ' ')}
                  </span>
                </div>

                <div>
                  <h3 className="font-display font-black text-lg text-slate-900 leading-snug">
                    {room.title}
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-2xl bg-emerald-50/80 border border-emerald-100">
                      <div className="text-[10px] font-bold text-emerald-700 uppercase">
                        Prize Pool
                      </div>
                      <div className="font-display font-black text-base text-emerald-900">
                        {formatPrizeMoney(room.prize_pool, currency)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-amber-50/80 border border-amber-100">
                      <div className="text-[10px] font-bold text-amber-700 uppercase">
                        Ticket Price
                      </div>
                      <div className="font-display font-black text-base text-amber-900">
                        {formatMoney(room.ticket_price, currency)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Fill Progress */}
                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                    <span>
                      {room.tickets_sold} / {room.max_tickets} Tickets Sold
                    </span>
                    <span className="text-emerald-700">
                      {room.status === 'UPCOMING'
                        ? `Starts in ${formatCountdown(room.starts_at, nowMs)}`
                        : room.status === 'LIVE'
                          ? `${room.called_numbers?.length || 0} / 90 Balls`
                          : 'Finished'}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-500 transition-all"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                </div>

                {/* Multi-Winner Prizes */}
                <div className="flex flex-wrap gap-1.5">
                  {room.prizes_config?.map((p) => (
                    <span
                      key={p.key}
                      className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px] font-bold text-slate-700"
                    >
                      {p.label}: {formatPrizeMoney(p.payout_per_winner, currency)} ×{p.max_winners}
                    </span>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 border-t border-emerald-100 space-y-2">
                {room.my_tickets_count > 0 && (
                  <div className="text-[11px] font-extrabold text-emerald-700 flex items-center gap-1.5">
                    <i className="fa-solid fa-ticket" />
                    <span>You hold {room.my_tickets_count} ticket(s) in this room</span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {room.status !== 'COMPLETED' && (
                    <>
                      <select
                        aria-label="Ticket Quantity"
                        value={qty}
                        onChange={(e) =>
                          setBuyQtyByRoom((prev) => ({ ...prev, [room.id]: Number(e.target.value) }))
                        }
                        className="px-2.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800"
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? 'Ticket' : 'Tickets'}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={buyingRoomId === room.id || room.tickets_sold >= room.max_tickets}
                        onClick={() => handleBuyTickets(room)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-amber-600 hover:brightness-105 text-white font-display font-extrabold text-xs shadow transition disabled:opacity-50"
                      >
                        {buyingRoomId === room.id
                          ? 'Buying...'
                          : `Buy (${formatMoney(totalCost, currency)})`}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onEnterRoom(room.id)}
                    className="py-2.5 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-extrabold text-xs shadow transition"
                  >
                    {room.status === 'LIVE' ? 'Watch / Play' : 'Open Room'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {filteredRooms.length === 0 && (
          <div className="col-span-full glass-card rounded-3xl p-10 text-center text-sm font-semibold text-slate-500">
            No contest rooms match this filter right now.
          </div>
        )}
      </div>

      <section aria-labelledby="winning-patterns-heading" className="glass-card rounded-[1.7rem] p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-emerald-100 pb-4">
          <div>
            <h2 id="winning-patterns-heading" className="flex items-center gap-2.5 font-display text-xl font-black text-slate-900">
              <i className="fa-solid fa-crown text-amber-500" aria-hidden="true" />
              8 winning patterns
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              New pools offer one prize per pattern. Check each room for its available prizes.
            </p>
          </div>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900">
            One prize per player in new pools
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WINNING_PATTERNS.map(({ name, detail, style }) => (
            <div key={name} className={`rounded-2xl border p-3.5 ${style}`}>
              <dt className="font-display text-sm font-extrabold">{name}</dt>
              <dd className="mt-1 text-xs leading-relaxed text-slate-700">{detail}</dd>
            </div>
          ))}
        </dl>
      </section>
    </section>
  );
}
