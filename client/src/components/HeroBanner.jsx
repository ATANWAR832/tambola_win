import React from 'react';

export default function HeroBanner({ megaJackpotText }) {
  return (
    <div className="max-w-3xl mx-auto rounded-2xl sm:rounded-3xl p-4 sm:p-5 bg-gradient-to-r from-emerald-950 via-teal-900 to-amber-700 text-white shadow-xl border border-amber-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 flex items-center justify-center shadow-md shrink-0 text-xl">
          <i className="fa-solid fa-trophy" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] sm:text-[11px] font-display font-extrabold tracking-widest text-amber-300 uppercase">
            TAMBOLA WIN PRO • LIVE CASH ARENA
          </div>
          <h1 className="font-display font-black text-xl sm:text-2xl leading-tight">
            Everyone can win Real Cash
          </h1>
          <p className="text-xs text-emerald-100/90 truncate sm:whitespace-normal">
            Instant UPI &amp; USDT (BEP20) Payouts • Verified Random Draw
          </p>
        </div>
      </div>

      <div className="px-4 py-2 rounded-2xl border border-amber-300/45 bg-black/15 text-left sm:text-right shrink-0">
        <div className="text-[10px] font-extrabold tracking-wider text-amber-200 uppercase">
          MEGA JACKPOT
        </div>
        <div className="font-display font-extrabold text-sm text-amber-300">
          {megaJackpotText || 'Daily 5Cr Pool is Active'}
        </div>
      </div>
    </div>
  );
}
