import React from 'react';
import { CURRENCIES, formatMoney } from '../utils/currency.js';

export default function Header({
  currency,
  onCurrencyChange,
  user,
  admin,
  activeView,
  onNavigate,
  onOpenWallet,
  onLogoutPlayer,
  onLogoutAdmin,
  activeRoomId,
}) {
  const totalBalance = user ? Number(user.deposit_balance) + Number(user.winning_balance) : 0;

  const navItems = [
    { id: 'lobby', label: 'Contests', icon: 'fa-trophy', iconColor: 'bg-amber-100 text-amber-700' },
    { id: 'live', label: 'Live Game Room', icon: 'fa-tower-broadcast', iconColor: 'bg-orange-100 text-orange-700', needsRoom: true },
    { id: 'wallet', label: 'Wallet', icon: 'fa-wallet', iconColor: 'bg-emerald-100 text-emerald-700' },
    { id: 'account', label: 'Account', icon: 'fa-user-shield', iconColor: 'bg-violet-100 text-violet-700' },
    { id: 'refer', label: 'Refer & Earn', icon: 'fa-gift', iconColor: 'bg-pink-100 text-pink-700' },
    { id: 'support', label: 'Support Desk', icon: 'fa-headset', iconColor: 'bg-sky-100 text-sky-700' },
  ];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-emerald-100 shadow-sm">
      <div className={`${user && !admin ? 'max-w-[88rem]' : 'max-w-7xl'} mx-auto px-3 sm:px-6 h-16 sm:h-[4.5rem] flex items-center justify-between gap-2`}>
        <button
          type="button"
          onClick={() => {
            if (admin) return;
            onNavigate(user ? 'lobby' : 'auth');
          }}
          aria-label="Tambola Win Pro"
          className="flex min-w-0 items-center gap-1.5 text-left sm:gap-2"
        >
          <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-amber-500 text-white font-display font-black text-sm sm:text-base flex items-center justify-center shadow-md shrink-0">
            TW
          </div>
          <div className="min-w-0">
            <div className="truncate font-display font-black text-sm sm:text-xl leading-none tracking-tight">
              <span className="text-slate-900">Tambola</span>
              <span className="text-emerald-600">Win</span>
              <span className="text-amber-600">Pro</span>
            </div>
            <div className="hidden sm:block text-[11px] font-bold text-emerald-700 mt-0.5">
              tambolawin.com • 600-Player Pools
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="relative shrink-0">
            <select
              id="currency-selector"
              aria-label="Select Currency"
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value)}
              className="w-[3.65rem] appearance-none rounded-xl border border-emerald-200 bg-emerald-50 py-1.5 pl-1.5 pr-4 text-[11px] font-extrabold text-emerald-900 cursor-pointer sm:w-auto sm:pl-2.5 sm:pr-7"
            >
              {Object.values(CURRENCIES).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <i className="fa-solid fa-chevron-down pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[8px] text-emerald-800 sm:right-2.5" aria-hidden="true" />
          </div>

          {user && !admin && (
            <>
              <button
                id="header-wallet-btn"
                type="button"
                onClick={onOpenWallet}
                aria-label={`Open wallet · ${formatMoney(totalBalance, currency)} balance`}
                className="px-2 sm:px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-display font-extrabold text-xs shadow-sm flex items-center gap-1.5 transition"
              >
                <i className="fa-solid fa-wallet" />
                <span id="header-wallet-balance" className="max-w-[4rem] truncate sm:max-w-none">{formatMoney(totalBalance, currency)}</span>
                <i className="fa-solid fa-plus hidden sm:inline" aria-hidden="true" />
              </button>

              <div id="header-player-badge" className="flex items-center gap-1.5">
                <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800">
                  <i className="fa-solid fa-circle-user text-emerald-600" />
                  <span id="header-player-name" className="max-w-[120px] truncate">
                    {user.full_name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onLogoutPlayer}
                  title="Logout"
                  className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold transition"
                >
                  <i className="fa-solid fa-right-from-bracket" />
                </button>
              </div>
            </>
          )}

          {admin && (
            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-amber-300 text-xs font-extrabold flex items-center gap-1.5">
                <i className="fa-solid fa-shield-halved" />
                {admin.username}
              </span>
              <button
                type="button"
                onClick={onLogoutAdmin}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold transition"
              >
                Exit Admin
              </button>
            </div>
          )}
        </div>
      </div>

      {user && !admin && (
        <nav
          id="player-nav-bar"
          className="border-t border-emerald-100 bg-gradient-to-r from-emerald-50/90 via-white to-amber-50/90"
        >
          <div className="max-w-[88rem] mx-auto px-3 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto lg:justify-center [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              const locked = item.needsRoom && !activeRoomId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.id === 'wallet' ? onOpenWallet() : onNavigate(item.id)}
                  disabled={locked}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-2.5 py-1.5 border rounded-xl text-xs font-display font-extrabold whitespace-nowrap flex items-center gap-2 transition ${
                    isActive
                      ? 'border-emerald-400 bg-emerald-100 text-emerald-950 shadow-sm'
                      : 'border-emerald-200/70 bg-white text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  <i className={`fa-solid ${item.icon} ${item.iconColor} rounded-md p-1.5`} aria-hidden="true" />
                  <span>{item.label}</span>
                  {locked && (
                    <span
                      id="nav-live-lock-badge"
                      className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black"
                    >
                      LOCKED
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
