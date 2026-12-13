import React, { useEffect, useRef, useState } from 'react';
import { supportLinks } from '../utils/supportLinks.js';

export function SupportLinks({ links, floating = false, onSelect }) {
  return links.map(({ channel, label, subtitle, href }) => (
    <a
      key={channel}
      id={floating ? `floating-${channel}-btn` : `support-page-${channel === 'whatsapp' ? 'wa' : 'tg'}-btn`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onSelect}
      className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-display text-xs font-extrabold text-white shadow-sm transition focus-visible:ring-2 focus-visible:ring-offset-2 ${
        channel === 'whatsapp'
          ? 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-600'
          : 'bg-sky-600 hover:bg-sky-700 focus-visible:ring-sky-600'
      }`}
    >
      <i className={`fa-brands fa-${channel} text-lg shrink-0`} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-left">
        <div className="leading-tight">{label}</div>
        {subtitle && (
          <div className="truncate text-[10px] font-semibold text-white/85">{subtitle}</div>
        )}
      </div>
      {floating && <i className="fa-solid fa-arrow-up-right-from-square ml-auto text-[10px] shrink-0" aria-hidden="true" />}
    </a>
  ));
}

export default function FloatingSupport({ settings }) {
  const [open, setOpen] = useState(false);
  const container = useRef(null);
  const trigger = useRef(null);
  const links = supportLinks(settings);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event) {
      if (!container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  if (!links.length) return null;

  function closeMenu() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      id="floating-support"
      ref={container}
      onKeyDown={(event) => { if (event.key === 'Escape' && open) closeMenu(); }}
      className="fixed bottom-14 sm:bottom-16 right-4 z-40 flex flex-col-reverse items-end gap-2"
    >
      <button
        id="floating-support-toggle"
        ref={trigger}
        type="button"
        aria-label="Open Support Menu"
        aria-controls="support-options"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-12 w-12 sm:h-auto sm:w-auto items-center justify-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 sm:px-4 sm:py-3 font-display text-xs font-extrabold text-white shadow-xl ring-2 ring-white/80 hover:brightness-110 transition"
      >
        <i className={`fa-solid ${open ? 'fa-xmark' : 'fa-headset'} text-base`} aria-hidden="true" />
        <span className="hidden sm:inline">Support</span>
      </button>

      <div
        id="support-options"
        hidden={!open}
        className="w-60 rounded-2xl border border-emerald-200 bg-white p-2.5 shadow-2xl space-y-2"
      >
        <div className="px-1 pt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
          24/7 Player Support
        </div>
        <SupportLinks links={links} floating onSelect={closeMenu} />
      </div>
    </div>
  );
}
