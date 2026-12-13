import React from 'react';

const PREVIEW_BALLS = [9, 27, 45, 72, 90];

export default function HeroBanner({ megaJackpotText }) {
  return (
    <div className="relative overflow-hidden max-w-4xl mx-auto rounded-3xl p-4 sm:p-6 bg-gradient-to-br from-[#022c22] via-[#064e3b] to-[#0f3d3e] text-white shadow-[0_22px_50px_-14px_rgba(6,78,59,0.55)] border border-amber-400/35">
      {/* Decorative backdrop highlights and subtle Tambola grid texture */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-300/80 to-transparent" />
      <div className="pointer-events-none absolute -top-16 -left-16 w-52 h-52 rounded-full bg-emerald-400/15 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-20 -right-12 w-64 h-64 rounded-full bg-amber-400/20 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(251,191,36,0.12)_1px,transparent_1px)] [background-size:18px_18px] opacity-40" />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-5">
        <div className="min-w-0 space-y-2.5">
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-200 via-amber-400 to-orange-500 p-[2px] shadow-lg shadow-amber-500/25 shrink-0">
              <div className="w-full h-full rounded-[14px] bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 flex items-center justify-center relative">
                <i className="fa-solid fa-trophy text-xl sm:text-2xl" />
                <i className="fa-solid fa-star text-[8px] sm:text-[9px] text-amber-950/60 absolute top-1 right-1 sm:top-1.5 sm:right-1.5" />
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 text-[9.5px] sm:text-[10px] font-display font-extrabold tracking-widest text-emerald-200 uppercase">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  TAMBOLA WIN PRO • LIVE ARENA
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/30 text-[9.5px] sm:text-[10px] font-display font-extrabold tracking-wider text-amber-200 uppercase">
                  90-Ball Pools
                </span>
              </div>

              <h1 className="font-display font-black text-xl sm:text-[28px] leading-tight tracking-tight text-white">
                Everyone can win{' '}
                <span className="bg-gradient-to-r from-amber-200 via-yellow-300 to-amber-400 bg-clip-text text-transparent">
                  Real Cash
                </span>
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10.5px] sm:text-[11px] font-semibold text-emerald-50">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/10">
              <i className="fa-solid fa-bolt text-amber-300 text-[10px]" />
              Instant UPI &amp; USDT (BEP20)
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/10">
              <i className="fa-solid fa-shield-halved text-emerald-300 text-[10px]" />
              Verified Random Draw
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/10">
              <i className="fa-solid fa-percent text-amber-300 text-[10px]" />
              5% Referral Commission
            </span>
          </div>
        </div>

        <div className="shrink-0 rounded-2xl border border-amber-300/45 bg-gradient-to-br from-amber-400/20 via-amber-500/10 to-slate-950/55 backdrop-blur-sm px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-inner md:min-w-[235px]">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-display font-extrabold tracking-widest text-amber-200 uppercase">
              <i className="fa-solid fa-crown text-amber-300" />
              MEGA JACKPOT
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-300 text-slate-950 text-[9px] font-black uppercase tracking-wider">
              LIVE
            </span>
          </div>

          <div className="font-display font-black text-base sm:text-lg text-white mt-1 leading-snug">
            {megaJackpotText || 'Daily 5Cr Pool is Active'}
          </div>

          <div className="mt-2 pt-2 border-t border-amber-200/20 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-1">
              {PREVIEW_BALLS.map((ball) => (
                <span
                  key={ball}
                  className="w-6 h-6 rounded-full bg-gradient-to-br from-white to-amber-100 text-slate-900 font-display font-black text-[10px] flex items-center justify-center shadow-sm border border-amber-300/70"
                >
                  {ball}
                </span>
              ))}
            </div>
            <span className="text-[10px] font-bold text-amber-200/90 uppercase tracking-wider whitespace-nowrap">
              24/7 Draws
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
