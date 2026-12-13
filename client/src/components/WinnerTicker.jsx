import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { formatPrizeMoney } from '../utils/currency.js';
import { buildWinnerTickerItems } from '../utils/winnerTicker.js';

export default function WinnerTicker({ currency, refreshSignal = 0 }) {
  const [liveWinners, setLiveWinners] = useState([]);

  useEffect(() => {
    let active = true;

    async function fetchWinners() {
      try {
        const res = await api.public.getWinners();
        if (active && Array.isArray(res?.winners)) {
          setLiveWinners(res.winners);
        }
      } catch {
        // Keep current or showcase items if network fetch fails
      }
    }

    fetchWinners();
    const timer = window.setInterval(fetchWinners, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [refreshSignal]);

  const items = useMemo(() => buildWinnerTickerItems(liveWinners), [liveWinners]);
  const hasLiveWinners = liveWinners.some((w) => Number(w.payout_amount) > 0);
  const trackItems = useMemo(() => [...items, ...items], [items]);

  return (
    <div
      id="winner-ticker-strip"
      aria-label="Recent cash winners"
      className="winner-ticker-wrap relative w-full overflow-hidden bg-gradient-to-r from-black via-slate-950 to-black text-white border-b border-amber-400/25 shadow-md"
    >
      <div className="max-w-[88rem] mx-auto flex items-center">
        {/* Anchored left badge */}
        <div className="relative z-10 shrink-0 bg-black/95 pl-3 pr-3 sm:pl-6 sm:pr-4 py-2 border-r border-white/10 flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          <span className="font-display font-black text-[10px] sm:text-[11px] tracking-widest uppercase text-amber-300">
            {hasLiveWinners ? 'LIVE WINNERS' : 'RECENT WINNERS'}
          </span>
        </div>

        {/* Continuously rotating horizontal track */}
        <div className="flex-1 overflow-hidden py-2">
          <div className="winner-ticker-track items-center gap-6 px-4">
            {trackItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="flex items-center gap-2 whitespace-nowrap text-xs"
              >
                <i className="fa-solid fa-trophy text-amber-400 text-[11px]" aria-hidden="true" />
                <span className="font-display font-bold text-white">{item.winner_name}</span>
                <span className="text-slate-400">won</span>
                <span className="font-display font-black text-emerald-400">
                  {formatPrizeMoney(item.payout_amount, currency)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-amber-200">
                  {item.prize_label}
                </span>
                <span className="text-white/20 pl-2" aria-hidden="true">•</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
