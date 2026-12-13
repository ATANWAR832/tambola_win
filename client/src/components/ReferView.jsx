import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';

export default function ReferView({ user, currency, addToast }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.auth
      .me()
      .then(setData)
      .catch((err) => addToast(err.message, 'error'));
  }, [addToast]);

  const commissionPct = data?.stats?.referral_commission_pct ?? 5;
  const totalCommission = Number(data?.stats?.total_referral_commission ?? 0);
  const referrals = data?.referrals || [];

  function handleCopyCode() {
    navigator.clipboard?.writeText(user.referral_code);
    addToast(`Copied referral code ${user.referral_code}!`, 'success');
  }

  return (
    <section id="view-player-refer" className="space-y-5">
      <div className="glass-card rounded-3xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
              REFER &amp; EARN · {commissionPct}% LIVE COMMISSION
            </span>
            <h1 className="font-display font-black text-2xl text-slate-900 mt-2">
              Earn {commissionPct}% on every ticket they buy
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Share your code with friends. Only you earn a {commissionPct}% commission credited straight to your
              deposit balance whenever your referred players purchase contest tickets.
            </p>
          </div>
        </div>

        <div id="player-referral-box" className="space-y-4">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 to-amber-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-extrabold text-emerald-700 uppercase">
                Your Unique Referral Code
              </div>
              <div className="font-mono font-black text-2xl text-slate-900 tracking-wider">
                {user.referral_code}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-display font-extrabold text-xs shadow transition"
            >
              <i className="fa-solid fa-copy mr-1.5" />
              Copy Code
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-[10px] font-extrabold text-slate-500 uppercase">
                Total Friends Referred
              </div>
              <div className="font-display font-black text-2xl text-slate-900 mt-1">
                {referrals.length}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-[10px] font-extrabold text-slate-500 uppercase">
                {commissionPct}% Ticket Commission Earned
              </div>
              <div className="font-display font-black text-2xl text-emerald-700 mt-1">
                {formatMoney(totalCommission, currency)}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-display font-bold text-sm text-slate-800">Referred Players</h3>
            {referrals.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50 text-xs text-slate-500 text-center">
                No referrals yet. Share {user.referral_code} with friends so they can use it when they sign up.
              </div>
            ) : (
              referrals.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800">{r.full_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.tickets_bought ?? 0} ticket{(r.tickets_bought ?? 0) === 1 ? '' : 's'} bought
                    </div>
                  </div>
                  <span className="font-extrabold text-emerald-700">
                    +{formatMoney(r.commission_earned ?? 0, currency)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
