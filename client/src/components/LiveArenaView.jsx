import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiUrl, getPlayerToken } from '../api/client.js';
import { formatPrizeMoney } from '../utils/currency.js';
import RoomPrizeBreakdown from './RoomPrizeBreakdown.jsx';

export default function LiveArenaView({
  roomId,
  playerId,
  currency,
  onBackToLobby,
  onUpdateBalances,
  addToast,
}) {
  const [room, setRoom] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [claims, setClaims] = useState([]);
  const [autoDaub, setAutoDaub] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [claimingKey, setClaimingKey] = useState(null);
  const [buyingQty, setBuyingQty] = useState(1);
  const [buying, setBuying] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const latestLoad = useRef(0);

  const loadRoomState = useCallback(async () => {
    if (!roomId) return;
    const request = ++latestLoad.current;
    try {
      const data = await api.rooms.get(roomId);
      if (request !== latestLoad.current) return;
      setRoom(data.room);
      setTickets(data.tickets);
      setClaims(data.claims);
      setLoadError('');
    } catch (err) {
      if (request === latestLoad.current) setLoadError(err.message);
    } finally {
      if (request === latestLoad.current) setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    setLoading(true);
    setRoom(null);
    setLoadError('');
    loadRoomState();
    return () => { latestLoad.current += 1; };
  }, [loadRoomState]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Subscribe to Server-Sent Events for instant live draws & prize claims
  useEffect(() => {
    if (!roomId) return undefined;
    if (import.meta.env.VITE_ROOM_POLLING === 'true') {
      let active = true;
      let timer;
      async function refresh() {
        if (!document.hidden) await loadRoomState();
        if (active) timer = window.setTimeout(refresh, 1500);
      }
      timer = window.setTimeout(refresh, 1500);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    const token = getPlayerToken();
    const streamPath = `/api/rooms/${roomId}/stream?token=${encodeURIComponent(token || '')}`;
    const es = new EventSource(apiUrl(streamPath));
    let connected = false;
    es.addEventListener('open', () => {
      if (connected) loadRoomState();
      connected = true;
    });
    es.addEventListener('tickets_sold', loadRoomState);

    es.addEventListener('ball_called', (e) => {
      const payload = JSON.parse(e.data);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              status: payload.status,
              current_ball: payload.current_ball,
              called_numbers: payload.called_numbers,
              claims_close_at: payload.claims_close_at,
            }
          : prev
      );
    });

    es.addEventListener('room_status', (e) => {
      const payload = JSON.parse(e.data);
      setRoom((prev) => prev ? { ...prev, ...payload, sales_open: false } : prev);
      if (payload.status === 'CANCELLED') {
        loadRoomState();
      }
    });

    es.addEventListener('room_config', (e) => {
      const updates = JSON.parse(e.data);
      setRoom((prev) => (prev ? { ...prev, ...updates } : prev));
    });

    es.addEventListener('claim_won', (e) => {
      const payload = JSON.parse(e.data);
      setClaims((prev) => {
        if (prev.some((c) => c.id === payload.claim.id)) return prev;
        return [payload.claim, ...prev];
      });
      setRoom((prev) => (prev ? { ...prev, status: payload.room_status } : prev));
      loadRoomState();
      addToast(
        `${payload.claim.winner_name} won ${payload.claim.prize_label}!`,
        'success'
      );
    });

    return () => es.close();
  }, [roomId, addToast, loadRoomState]);

  useEffect(() => {
    if (room?.status === 'CANCELLED') {
      api.auth.me().then(({ user }) => onUpdateBalances(user)).catch(() => {});
    }
  }, [room?.status, onUpdateBalances]);

  const calledNumbers = useMemo(() => room?.called_numbers || [], [room]);
  const calledSet = useMemo(() => new Set(calledNumbers), [calledNumbers]);
  const recentBalls = useMemo(() => [...calledNumbers].slice(-7).reverse(), [calledNumbers]);

  const prestartSeconds = room?.starts_at
    ? Math.max(0, Math.floor((new Date(room.starts_at).getTime() - nowMs) / 1000))
    : 0;

  async function handleToggleCellDaub(ticket, num) {
    if (!calledSet.has(num)) {
      addToast(`Number ${num} hasn't been called yet!`, 'warning');
      return;
    }
    try {
      const res = await api.rooms.daub(room.id, ticket.id, num);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id ? { ...t, daubed_numbers: res.daubed_numbers } : t
        )
      );
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleClaimPrize(ticket, prizeKey) {
    setClaimingKey(`${ticket.id}:${prizeKey}`);
    try {
      const res = await api.rooms.claim(room.id, ticket.id, prizeKey);
      onUpdateBalances(res.balances);
      setClaims((prev) =>
        prev.some((c) => c.id === res.claim.id) ? prev : [res.claim, ...prev]
      );
      setRoom((prev) => (prev ? { ...prev, status: res.room_status } : prev));
      addToast(
        `Claim Verified! Won ${formatPrizeMoney(res.claim.payout_amount, currency)} for ${res.claim.prize_label}!`,
        'success'
      );
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setClaimingKey(null);
    }
  }

  async function handleBuyMore() {
    setBuying(true);
    try {
      const res = await api.rooms.buy(room.id, buyingQty);
      onUpdateBalances(res.balances);
      await loadRoomState();
      addToast(`Added ${res.tickets.length} ticket(s) to this arena!`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBuying(false);
    }
  }

  if (!roomId) {
    return (
      <section id="view-player-live" className="glass-card rounded-3xl p-8 text-center space-y-3">
        <i className="fa-solid fa-ticket text-3xl text-emerald-600" />
        <h2 className="font-display font-black text-xl text-slate-900">No Contest Room Selected</h2>
        <p className="text-xs text-slate-500">
          Choose any contest room from the Lobby to view live number draws and play your tickets.
        </p>
        <button
          type="button"
          onClick={onBackToLobby}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-display font-extrabold text-xs shadow"
        >
          Go to Contest Lobby
        </button>
      </section>
    );
  }

  if (loading || !room) {
    return (
      <section id="view-player-live" className="glass-card rounded-3xl p-10 text-center text-sm font-bold text-slate-500">
        {loadError ? (
          <div className="space-y-3">
            <p role="alert">{loadError}</p>
            <button type="button" onClick={loadRoomState} className="rounded-xl bg-emerald-700 px-4 py-2 text-white">Retry</button>
            <button type="button" onClick={onBackToLobby} className="ml-2 rounded-xl bg-slate-100 px-4 py-2 text-slate-900">Lobby</button>
          </div>
        ) : 'Loading Live Tambola Arena…'}
      </section>
    );
  }

  const claimCountsByKey = {};
  for (const c of claims) {
    claimCountsByKey[c.prize_key] = (claimCountsByKey[c.prize_key] || 0) + 1;
  }
  const wonPrizeInRoom = room.single_prize_per_player
    && claims.some((claim) => claim.is_mine || claim.user_id === playerId);
  const claimsClosed = room.status === 'CANCELLED' || (room.dynamic_prizes && (
    room.status === 'COMPLETED' || (room.claims_close_at && new Date(room.claims_close_at).getTime() <= nowMs)
  ));
  const salesOpen = room.sales_open && (!room.dynamic_prizes || new Date(room.starts_at).getTime() > nowMs);

  return (
    <section id="view-player-live" className="space-y-5">
      {room.status === 'UPCOMING' && (
        <div
          id="live-prestart-banner"
          className="rounded-2xl p-4 bg-amber-500 text-slate-950 font-display font-black text-center text-sm sm:text-base shadow-lg"
        >
          Draw scheduled in{' '}
          <span id="live-prestart-seconds" className="text-xl underline">
            {prestartSeconds}s
          </span>{' '}
          {salesOpen && ' · Ticket sales are open'}
          <p className="mt-1 text-xs font-semibold">
            {room.tickets_sold < room.min_tickets_to_start
              ? `At least ${room.min_tickets_to_start} tickets (50%) must sell by the scheduled start or the draw will be cancelled and tickets refunded.`
              : '50% ticket minimum reached.'}
          </p>
        </div>
      )}

      {/* Room Header & Caller */}
      <div className="glass-card rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span
                id="live-room-status-pill"
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  room.status === 'LIVE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : room.status === 'UPCOMING'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {room.status}
              </span>
              <span id="live-room-code" className="text-xs font-mono font-bold text-slate-500">
                {room.room_code}
              </span>
              <span className="text-xs font-bold text-emerald-700">
                • Pool {formatPrizeMoney(room.prize_pool, currency)}
              </span>
            </div>
            <h2
              id="live-room-title"
              className="font-display font-black text-xl sm:text-2xl text-slate-900 mt-1"
            >
              {room.title}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 cursor-pointer">
              <input
                type="checkbox"
                checked={autoDaub}
                onChange={(e) => setAutoDaub(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>Auto-Daub</span>
            </label>
            <button
              type="button"
              onClick={onBackToLobby}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-display font-extrabold text-xs transition"
            >
              ← Lobby
            </button>
          </div>
        </div>

        {/* Caller Strip */}
        <div className="rounded-2xl p-4 bg-gradient-to-r from-emerald-950 via-teal-900 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              id="live-current-ball"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 font-display font-black text-3xl sm:text-4xl flex items-center justify-center shadow-xl shrink-0"
            >
              {room.current_ball || '--'}
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                Current Ball Called
              </div>
              <div className="text-sm font-semibold text-white mt-0.5">
                Called:{' '}
                <span id="live-called-count" className="text-amber-300 font-black">
                  {calledNumbers.length} / 90
                </span>
              </div>
              <div className="text-[11px] text-emerald-200/80 mt-0.5">
                {room.tickets_sold} / {room.max_tickets} tickets sold
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
              Recent Balls
            </div>
            <div id="live-recent-balls" className="flex items-center gap-1.5 flex-wrap">
              {recentBalls.length === 0 ? (
                <span className="text-xs text-emerald-200/70">Waiting for first ball...</span>
              ) : (
                recentBalls.map((num, idx) => (
                  <span
                    key={`${num}-${idx}`}
                    className={`w-8 h-8 rounded-full flex items-center justify-center font-display font-black text-xs ${
                      idx === 0
                        ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-200'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    {num}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {room.claims_close_at && !claimsClosed && room.status !== 'COMPLETED' && (
        <p className="rounded-xl bg-amber-100 p-3 text-sm font-bold text-amber-950">
          Final claims close in {Math.ceil((new Date(room.claims_close_at).getTime() - nowMs) / 1000)} seconds.
        </p>
      )}
      <RoomPrizeBreakdown room={room} claims={claims} currency={currency} claimsClosed={claimsClosed || room.status === 'COMPLETED'} />

      {/* Main Arena Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Player Standing + Tickets */}
        <div className="lg:col-span-7 space-y-4">
          <div
            id="live-player-standing-box"
            className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <div className="text-xs font-extrabold text-emerald-900">
                Your Tickets in Arena: {tickets.length}
              </div>
              <div className="text-[11px] text-emerald-700">
                {autoDaub
                  ? 'Auto-Daub marks called numbers automatically. Hit Claim as soon as a prize qualifies!'
                  : 'Tap called numbers on your ticket to daub manually, then hit Claim!'}
              </div>
              {wonPrizeInRoom && (
                <div role="status" className="mt-1 text-xs font-bold text-emerald-900">
                  You won a prize in this room. Each player can win one pattern.
                </div>
              )}
            </div>

            {salesOpen && room.tickets_sold < room.max_tickets && tickets.length < 12 && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Buy more tickets quantity"
                  value={buyingQty}
                  onChange={(e) => setBuyingQty(Number(e.target.value))}
                  className="px-2 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs font-extrabold"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      +{n}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={buying}
                  onClick={handleBuyMore}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-sm transition disabled:opacity-50"
                >
                  {buying ? 'Buying...' : `Buy (${formatPrizeMoney(room.ticket_price * buyingQty, currency)})`}
                </button>
              </div>
            )}
          </div>

          <div id="live-player-tickets-container" className="space-y-4">
            {tickets.length === 0 ? (
              <div className="glass-card rounded-3xl p-8 text-center space-y-2">
                <p className="font-display font-bold text-slate-700">
                  You don&apos;t own a ticket in this room yet.
                </p>
                <p className="text-xs text-slate-500">
                  {salesOpen ? `Purchase a ticket for ${formatPrizeMoney(room.ticket_price, currency)} to enter the room.` : 'You have no tickets for this room.'}
                </p>
              </div>
            ) : (
              tickets.map((ticket) => {
                const manualDaubSet = new Set(ticket.daubed_numbers || []);
                const ticketNumbers = ticket.grid.flat().filter((n) => n !== null);
                const hitCount = ticketNumbers.filter(
                  (n) => calledSet.has(n) && (autoDaub || manualDaubSet.has(n))
                ).length;

                return (
                  <div key={ticket.id} className="glass-card rounded-3xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-black text-emerald-800">
                        TICKET #{ticket.ticket_code}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                        {hitCount} / 15 Matched
                      </span>
                    </div>

                    {/* Authentic 3x9 Tambola Grid */}
                    <div className="grid grid-cols-9 gap-1 sm:gap-1.5">
                      {ticket.grid.map((row, rIdx) =>
                        row.map((cell, cIdx) => {
                          if (cell === null) {
                            return (
                              <div
                                key={`${rIdx}-${cIdx}`}
                                className="ticket-cell-empty h-10 sm:h-12 rounded-xl"
                              />
                            );
                          }
                          const isCalled = calledSet.has(cell);
                          const isDaubed = isCalled && (autoDaub || manualDaubSet.has(cell));
                          return (
                            <button
                              key={`${rIdx}-${cIdx}`}
                              type="button"
                              onClick={() => handleToggleCellDaub(ticket, cell)}
                              className={`h-10 sm:h-12 rounded-xl font-display text-sm sm:text-base flex items-center justify-center ${
                                isDaubed
                                  ? 'ticket-cell-daubed'
                                  : isCalled
                                    ? 'ticket-cell-active ring-2 ring-amber-400'
                                    : 'ticket-cell-active'
                              }`}
                            >
                              {cell}
                            </button>
                          );
                        })
                      )}
                    </div>

                    {/* Prize Claim Buttons */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {room.prizes_config?.map((prize) => {
                        const claimedOnThisTicket = claims.some(
                          (c) => c.ticket_id === ticket.id && c.prize_key === prize.key
                        );
                        const totalForPrize = claimCountsByKey[prize.key] || 0;
                        const slotsFull = totalForPrize >= prize.max_winners;
                        const waitingForFirst = prize.key === 'SECOND_FULL_HOUSE'
                          && !claimCountsByKey.FULL_HOUSE;
                        const isBusy = claimingKey === `${ticket.id}:${prize.key}`;

                        return (
                          <button
                            key={prize.key}
                            type="button"
                            disabled={
                              claimedOnThisTicket ||
                              slotsFull ||
                              waitingForFirst ||
                              wonPrizeInRoom ||
                              claimsClosed ||
                              prize.payout_per_winner <= 0 ||
                              isBusy ||
                              room.status === 'UPCOMING'
                            }
                            onClick={() => handleClaimPrize(ticket, prize.key)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-display font-extrabold border transition flex items-center gap-1.5 ${
                              claimedOnThisTicket
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : slotsFull || waitingForFirst || wonPrizeInRoom
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                            }`}
                          >
                            <span>
                              {claimedOnThisTicket
                                ? `✓ ${prize.label}`
                                : slotsFull
                                  ? `${prize.label} (Full)`
                                  : waitingForFirst
                                    ? `${prize.label} (after 1st)`
                                    : `Claim ${prize.label}`}
                            </span>
                            <span className="opacity-80">
                              ({formatPrizeMoney(prize.payout_per_winner, currency)})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: 1-90 Master Board */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-black text-sm text-slate-900">
                1–90 Master Caller Board
              </h3>
              <span className="text-[11px] font-bold text-emerald-700">
                {calledNumbers.length} Called
              </span>
            </div>

            <div
              id="live-master-board"
              className="grid grid-cols-10 gap-1 text-center text-[11px] font-bold"
            >
              {Array.from({ length: 90 }, (_, i) => i + 1).map((num) => {
                const isCurrent = room.current_ball === num;
                const isCalled = calledSet.has(num);
                return (
                  <div
                    key={num}
                    className={`py-1.5 rounded-lg transition ${
                      isCurrent
                        ? 'bg-amber-400 text-slate-950 font-black ring-2 ring-amber-600 scale-105'
                        : isCalled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {num}
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
