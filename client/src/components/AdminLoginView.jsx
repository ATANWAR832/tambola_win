import React, { useState } from 'react';
import { api, setAdminToken } from '../api/client.js';

export default function AdminLoginView({ onAdminAuthenticated, onBackToPlayer, addToast }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await api.admin.login({
        username,
        password,
        totp_code: totpCode,
      });
      setAdminToken(res.token);
      onAdminAuthenticated(res.admin);
      addToast('Admin Control Panel unlocked.', 'success');
    } catch (err) {
      setErrorMsg(err.message);
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="view-admin-login" className="max-w-md mx-auto py-8">
      <div className="bg-white border-2 border-slate-900 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 flex items-center justify-center shadow-md">
            <i className="fa-solid fa-lock text-amber-400 text-2xl" />
          </div>
          <h2 className="font-display font-black text-2xl text-slate-900">Admin Security Login</h2>
          <p className="text-xs text-slate-500">Tambola Win Pro Master Control Panel</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-login-user"
              className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
            >
              ADMIN USERNAME
            </label>
            <input
              id="admin-login-user"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="tambola_win26"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-bold outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="admin-login-pass"
              className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
            >
              ADMIN PASSWORD
            </label>
            <input
              id="admin-login-pass"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-bold outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="admin-login-2fa"
              className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
            >
              GOOGLE AUTHENTICATOR 6-DIGIT CODE
            </label>
            <input
              id="admin-login-2fa"
              type="text"
              required
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="654321"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-mono font-black tracking-widest outline-none focus:border-slate-900"
            />
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center gap-2">
              <i className="fa-solid fa-circle-exclamation shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-display font-extrabold text-sm shadow-lg transition disabled:opacity-60"
          >
            {loading ? 'Verifying...' : 'Unlock Admin Control Panel'}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={onBackToPlayer}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 transition"
          >
            ← Return to Player Website
          </button>
        </div>
      </div>
    </section>
  );
}
