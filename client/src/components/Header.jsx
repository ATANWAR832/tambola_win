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
    { id: 'lobby', label: 'Lobby', icon: 'fa-trophy' },
    { id: 'live', label: 'Live Arena', icon: 'fa-circle-dot', needsRoom: true },
    { id: 'account', label: 'My Account', icon: 'fa-user-shield' },
    { id: 'refer', label: 'Refer & Earn', icon: 'fa-gift' },
    { id: 'support', label: 'Support', icon: 'fa-headset' },
  ];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-emerald-100 shadow-sm">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (admin) return;
            onNavigate(user ? 'lobby' : 'auth');
          }}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 via-teal-600 to-amber-500 text-white font-display font-black text-base flex items-center justify-center shadow-md shrink-0">
            TW
          </div>
          <div>
            <div className="font-display font-black text-lg sm:text-xl leading-none tracking-tight">
              <span className="text-slate-900">Tambola</span>
              <span className="text-emerald-600">Win</span>
              <span className="text-amber-600">Pro</span>
            </div>
            <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
              tambolawin.com • 600-Player Pools
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <select
            id="currency-selector"
            aria-label="Select Currency"
            value={currency}
            onChange={(e) => onCurrencyChange(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-900 cursor-pointer outline-none"
          >
            {Object.values(CURRENCIES).map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>

          {user && !admin && (
            <>
              <button
                id="header-wallet-btn"
                type="button"
                onClick={onOpenWallet}
                className="px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-display font-extrabold text-xs shadow-sm flex items-center gap-1.5 transition"
              >
                <i className="fa-solid fa-wallet" />
                <span id="header-wallet-balance">{formatMoney(totalBalance, currency)}</span>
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
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex items-center gap-1.5 overflow-x-auto">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              const locked = item.needsRoom && !activeRoomId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold whitespace-nowrap flex items-center gap-1.5 transition ${
                    isActive
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-emerald-100/70'
                  }`}
                >
                  <i className={`fa-solid ${item.icon}`} />
                  <span>{item.label}</span>
                  {locked && (
                    <span
                      id="nav-live-lock-badge"
                      className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black"
                    >
                      JOIN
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
