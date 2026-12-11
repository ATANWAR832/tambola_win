import React, { useEffect, useState } from 'react';
import { api, setPlayerToken } from '../api/client.js';
import { getFirebaseGoogleToken } from '../firebase.js';
import HeroBanner from './HeroBanner.jsx';

export default function AuthView({ megaJackpotText, onAuthenticated, addToast }) {
  const [tab, setTab] = useState('login');
  const [leftBall, setLeftBall] = useState(33);
  const [rightLucky, setRightLucky] = useState(52);
  const [loading, setLoading] = useState(false);
  const [googleSignIn, setGoogleSignIn] = useState(null);
  const googleProfile = googleSignIn?.step === 'profile';
  const googleLink = googleSignIn?.step === 'password';
  const isSignup = googleSignIn ? googleProfile : tab === 'signup';

  // Form states
  const [fullName, setFullName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [mobile, setMobile] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Forgot password inline panel
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    const interval = setInterval(() => {
      setLeftBall(Math.floor(Math.random() * 90) + 1);
      setRightLucky(Math.floor(Math.random() * 90) + 1);
    }, 1500);
    return () => clearInterval(interval);
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      if (googleSignIn) {
        const details = googleProfile
          ? { full_name: fullName, country_code: countryCode, mobile, referral_code: referralCode }
          : { password };
        await completeGoogleSignIn(googleSignIn.idToken, details);
      } else if (tab === 'login') {
        const res = await api.auth.login({ email, password });
        setPlayerToken(res.token);
        onAuthenticated(res.user);
        addToast(`Welcome back, ${res.user.full_name}!`, 'success');
      } else {
        const res = await api.auth.register({
          full_name: fullName,
          country_code: countryCode,
          mobile,
          referral_code: referralCode,
          email,
          password,
        });
        setPlayerToken(res.token);
        onAuthenticated(res.user);
        addToast('Account created! Welcome to Tambola Win Pro.', 'success');
      }
    } catch (err) {
      if (err.data?.code === 'invalid_google_token') cancelGoogleSignIn();
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    if (!email.trim()) {
      addToast('Enter your Email Address first, then click Forgot Password.', 'warning');
      return;
    }
    try {
      const res = await api.auth.forgotPassword(email.trim());
      setResetMode(true);
      addToast(
        res.dev_reset_code
          ? `Reset code issued (dev preview: ${res.dev_reset_code})`
          : res.message,
        'success'
      );
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleCompleteReset(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.auth.resetPassword({
        email: email.trim(),
        code: resetCode.trim(),
        new_password: newPassword,
      });
      addToast(res.message, 'success');
      setResetMode(false);
      setResetCode('');
      setNewPassword('');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function cancelGoogleSignIn() {
    setGoogleSignIn(null);
    setPassword('');
  }

  async function completeGoogleSignIn(idToken, details) {
    const res = await api.auth.googleSignIn({ id_token: idToken, ...details });
    if (res.next) {
      setGoogleSignIn({ idToken, step: res.next, email: res.email });
      if (res.next === 'profile') setFullName((name) => name || res.full_name);
      setPassword('');
      setResetMode(false);
      return;
    }
    setPlayerToken(res.token);
    onAuthenticated(res.user);
    addToast(`Welcome, ${res.user.full_name}!`, 'success');
  }

  async function handleGoogleAuth() {
    setLoading(true);
    try {
      await completeGoogleSignIn(await getFirebaseGoogleToken());
    } catch (err) {
      if (err.code === 'auth/popup-blocked') {
        addToast('Allow pop-ups for this site and try Google sign-in again.', 'warning');
      } else if (err.code === 'auth/unauthorized-domain') {
        addToast('This site is not authorized for Google sign-in in Firebase.', 'error');
      } else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
        addToast(err.message, 'error');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="view-player-auth" className="space-y-6 py-2">
      <HeroBanner megaJackpotText={megaJackpotText} />

      <div className="relative max-w-4xl mx-auto flex items-center justify-center">
        {/* Left animated decorative BALL card */}
        <div className="hidden xs:flex sm:flex flex-col items-center absolute left-0 sm:left-4 md:left-10 top-1/2 -translate-y-1/2 z-10 pointer-events-none select-none">
          <div className="animate-dice-left w-16 h-16 sm:w-24 sm:h-24 rounded-2xl bg-white border-2 border-emerald-300 shadow-lg flex flex-col items-center justify-center">
            <span className="text-[9px] sm:text-[10px] font-display font-extrabold text-emerald-600 uppercase tracking-wider">
              BALL
            </span>
            <span
              id="left-dice-number"
              className="font-display font-black text-xl sm:text-3xl md:text-4xl text-slate-900 leading-none my-0.5"
            >
              {leftBall}
            </span>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
            </div>
          </div>
          <span className="mt-2 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black tracking-wider">
            LIVE
          </span>
        </div>

        {/* Center Glass Auth Card */}
        <div className="glass-card w-full max-w-[440px] rounded-3xl p-5 sm:p-7 relative z-20">
          {!googleSignIn && (
            <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-emerald-50/90 border border-emerald-100 mb-5">
              <button
                id="tab-btn-login"
                type="button"
                disabled={loading}
                onClick={() => {
                  setTab('login');
                  setResetMode(false);
                }}
                className={`py-2.5 rounded-xl font-display font-extrabold text-sm transition ${
                  tab === 'login'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow'
                    : 'text-emerald-800 hover:bg-white/80'
                }`}
              >
                Login
              </button>
              <button
                id="tab-btn-signup"
                type="button"
                disabled={loading}
                onClick={() => {
                  setTab('signup');
                  setResetMode(false);
                }}
                className={`py-2.5 rounded-xl font-display font-extrabold text-sm transition ${
                  tab === 'signup'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow'
                    : 'text-emerald-800 hover:bg-white/80'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          <h2 id="auth-card-title" className="font-display font-black text-xl sm:text-2xl text-slate-900">
            {googleLink ? 'Link Your Google Account' : isSignup ? 'Create Player Account' : 'Player Account Login'}
          </h2>
          <p id="auth-card-subtitle" className="text-xs text-slate-500 mt-0.5 mb-5">
            {googleLink
              ? 'Enter your TambolaWin password once to link Google to your existing account.'
              : googleProfile
                ? 'Complete your player profile to continue with Google.'
                : isSignup
                  ? 'Register once to play 600-Player Cash Contests & claim instant winnings'
                  : 'Sign in with your Email & Password to join 600-Player Cash Contests'}
          </p>

          {resetMode ? (
            <form onSubmit={handleCompleteReset} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1">
                  6-Digit Reset Code *
                </label>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-mono font-bold outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1">
                  New Password *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-semibold outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-amber-600 text-white font-display font-extrabold text-sm shadow-lg transition disabled:opacity-60"
              >
                {loading ? 'Updating...' : 'Update Password'}
              </button>
              <button
                type="button"
                onClick={() => setResetMode(false)}
                className="w-full text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                ← Back to Login
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {isSignup && (
                <div id="signup-extra-fields" className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
                    >
                      FULL NAME *
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-semibold outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-mobile"
                      className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
                    >
                      MOBILE NUMBER *
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="auth-country-code"
                        aria-label="Country Code"
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        className="px-2.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800"
                      >
                        <option value="+91">IN +91</option>
                        <option value="+971">AE +971</option>
                        <option value="+1">US +1</option>
                        <option value="+44">UK +44</option>
                      </select>
                      <input
                        id="auth-mobile"
                        type="tel"
                        required
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="10-digit mobile number"
                        className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-semibold outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-referral"
                      className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
                    >
                      REFERRAL CODE (OPTIONAL)
                    </label>
                    <input
                      id="auth-referral"
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="e.g. TWP4821"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-mono font-bold uppercase outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide mb-1"
                >
                  EMAIL ADDRESS *
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={googleSignIn?.email ?? email}
                  readOnly={Boolean(googleSignIn)}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="player@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-semibold outline-none"
                />
              </div>

              {!googleProfile && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="auth-password"
                      className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wide"
                    >
                      PASSWORD *
                    </label>
                    {!isSignup && !googleSignIn && (
                      <button
                        id="btn-forgot-password"
                        type="button"
                        disabled={loading}
                        onClick={handleForgotPassword}
                        className="text-[11px] font-bold text-emerald-700 hover:underline"
                      >
                        Forgot Password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-emerald-500 text-sm font-semibold outline-none"
                  />
                </div>
              )}

              <button
                id="auth-submit-btn"
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-amber-600 hover:from-emerald-500 hover:to-amber-500 text-white font-display font-extrabold text-sm shadow-lg transition flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <i className={`fa-solid ${isSignup ? 'fa-user-plus' : 'fa-right-to-bracket'}`} />
                <span>
                  {loading
                    ? 'Please wait...'
                    : googleLink
                      ? 'Link and Sign In'
                      : isSignup
                        ? 'Create Account & Enter'
                        : 'Login to Dashboard'}
                </span>
              </button>
            </form>
          )}

          {googleSignIn ? (
            <button
              type="button"
              onClick={cancelGoogleSignIn}
              disabled={loading}
              className="mt-4 w-full text-xs font-bold text-slate-500 hover:text-slate-800"
            >
              Cancel Google sign-in
            </button>
          ) : (
            <>
              <div className="relative my-4 flex items-center justify-center">
                <div className="border-t border-slate-200 w-full" />
                <span className="bg-white px-3 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider shrink-0">
                  OR
                </span>
                <div className="border-t border-slate-200 w-full" />
              </div>
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={loading}
                className="w-full py-3 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-display font-bold text-xs shadow-sm transition flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <i className="fa-brands fa-google text-rose-500 text-sm" />
                <span>Continue with Google Account</span>
              </button>
            </>
          )}
        </div>

        {/* Right animated decorative LUCKY card */}
        <div className="hidden xs:flex sm:flex flex-col items-center absolute right-0 sm:right-4 md:right-10 top-1/2 -translate-y-1/2 z-10 pointer-events-none select-none">
          <div className="animate-dice-right w-16 h-16 sm:w-24 sm:h-24 rounded-2xl bg-white border-2 border-amber-300 shadow-lg flex flex-col items-center justify-center">
            <span className="text-[9px] sm:text-[10px] font-display font-extrabold text-amber-600 uppercase tracking-wider">
              LUCKY
            </span>
            <span
              id="right-dice-number"
              className="font-display font-black text-xl sm:text-3xl md:text-4xl text-amber-700 leading-none my-0.5"
            >
              {rightLucky}
            </span>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
            </div>
          </div>
          <span className="mt-2 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black tracking-wider">
            WIN
          </span>
        </div>
      </div>
    </section>
  );
}
