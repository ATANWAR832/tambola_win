import React from 'react';

export default function Footer({ onOpenAdmin }) {
  return (
    <footer className="bg-white border-t border-emerald-100 py-4 px-4 sm:px-6 text-[11px] text-slate-500 mt-auto">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
        <div className="text-center sm:text-left">
          © 2026 <strong className="text-slate-700">Tambola Win Pro (tambolawin.com)</strong> • 18+
          Skill &amp; Probability Entertainment • Fair Play Verified
        </div>
        <div className="flex items-center gap-2">
          <span>24h Guaranteed Payouts</span>
          <span>•</span>
          <button
            id="footer-admin-btn"
            type="button"
            onClick={onOpenAdmin}
            className="font-bold text-slate-600 hover:text-emerald-700 underline-offset-2 hover:underline"
          >
            Admin
          </button>
        </div>
      </div>
    </footer>
  );
}
