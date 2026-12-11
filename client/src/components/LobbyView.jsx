import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';

const TIER_STYLES = {
  STARTER: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SILVER: 'bg-slate-100 text-slate-800 border-slate-300',
  GOLD: 'bg-amber-100 text-amber-800 border-amber-300',
  DIAMOND: 'bg-cyan-100 text-cyan-800 border-cyan-300',
  MEGA_JACKPOT: 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 border-amber-300',
};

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
  const [buyQtyByRoom, setBuyQtyByRoom] = useState({});
  const [buyingRoomId, setBuyingRoomId] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const filteredRooms = rooms.filter((r) =>
    filterStatus === 'ALL' ? true : r.status === filterStatus
  );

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
        <div
          id="usdt-promo-popup"
          className="rounded-3xl p-4 sm:p-5 bg-gradient-to-r from-emerald-900 via-teal-800 to-amber-700 text-white shadow-2xl border-2 border-amber-300 relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center text-xl shadow-md shrink-0">
              <i className="fa-solid fa-coins" />
            </div>
            <div>
              <div className="text-[10px] font-display font-extrabold tracking-widest text-amber-300 uppercase">
                INSTANT ZERO-FEE RAILS • 24H PAYOUTS
              </div>
              <h2 className="font-display font-black text-lg sm:text-xl leading-tight">
                Deposit via UPI QR or USDT (BEP20) &amp; Enter 600-Player Cash Contests
              </h2>
              <p className="text-xs text-emerald-100/90 mt-0.5">
                Multi-winner prize pools on every draw: Early Five, Top/Middle/Bottom Line &amp; Full House!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenWallet}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-extrabold text-xs shadow transition"
            >
              Add Funds Now
            </button>
            <button
              type="button"
              onClick={() => setShowPromo(false)}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center justify-center"
              aria-label="Close promo banner"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Filter & Lobby Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-black text-2xl text-slate-900">
            600-Player Tambola Contest Lobby
          </h1>
          <p className="text-xs text-slate-500">
            Pick a contest room, grab up to 6 tickets per purchase, and daub live 1–90 draws.
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {['ALL', 'LIVE', 'UPCOMING', 'COMPLETED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold transition ${
                filterStatus === st
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white border border-emerald-200 text-slate-700 hover:bg-emerald-50'
              }`}
            >
              {st === 'ALL' ? 'All Contests' : st}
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
                        {formatMoney(room.prize_pool, currency)}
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
                      {p.label}: {formatMoney(p.payout_per_winner, currency)} ×{p.max_winners}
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
    </section>
  );
}
