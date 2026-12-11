import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';

export default function AccountView({ user, currency, onOpenWallet, onEnterRoom, addToast }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.auth
      .me()
      .then((res) => {
        if (active) setProfile(res);
      })
      .catch((err) => addToast(err.message, 'error'))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [addToast]);

  const stats = profile?.stats || { total_tickets: 0, total_wins: 0, total_winnings: 0 };
  const tickets = profile?.recent_tickets || [];

  return (
    <section id="view-player-account" className="space-y-5">
      <div className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-emerald-100">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-amber-500 text-white font-display font-black text-xl flex items-center justify-center shadow">
              {user.full_name?.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h1 className="font-display font-black text-xl text-slate-900">{user.full_name}</h1>
              <div className="text-xs text-slate-500">{user.email}</div>
              <div className="text-xs font-mono font-bold text-emerald-700 mt-0.5">
                {user.country_code} {user.mobile} • Code: {user.referral_code}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenWallet}
            className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-display font-extrabold text-xs shadow transition"
          >
            <i className="fa-solid fa-wallet mr-1.5" />
            Manage Wallet
          </button>
        </div>

        <div id="player-account-details" className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-5">
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
            <div className="text-[10px] font-extrabold text-emerald-700 uppercase">
              Deposit Balance
            </div>
            <div className="font-display font-black text-lg text-slate-900 mt-0.5">
              {formatMoney(user.deposit_balance, currency)}
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
            <div className="text-[10px] font-extrabold text-amber-700 uppercase">
              Winning Balance
            </div>
            <div className="font-display font-black text-lg text-slate-900 mt-0.5">
              {formatMoney(user.winning_balance, currency)}
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-extrabold text-slate-600 uppercase">
              Tickets Bought
            </div>
            <div className="font-display font-black text-lg text-slate-900 mt-0.5">
              {loading ? '...' : stats.total_tickets}
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-extrabold text-slate-600 uppercase">
              Total Winnings
            </div>
            <div className="font-display font-black text-lg text-emerald-700 mt-0.5">
              {loading ? '...' : formatMoney(stats.total_winnings, currency)}
            </div>
          </div>
        </div>
      </div>

      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-3">
        <h2 className="font-display font-black text-lg text-slate-900">Recent Tickets</h2>
        {tickets.length === 0 ? (
          <div className="text-xs text-slate-500 py-6 text-center">
            No tickets purchased yet. Visit the Lobby to join a contest!
          </div>
        ) : (
          <div className="space-y-2">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-extrabold text-slate-900">
                    {t.room_title}{' '}
                    <span className="font-mono text-emerald-700">({t.ticket_code})</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Room {t.room_code} • {t.room_status} • Entry{' '}
                    {formatMoney(t.ticket_price, currency)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterRoom(t.room_id)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
                >
                  Open Room
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
