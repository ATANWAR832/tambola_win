import React, { useEffect, useRef, useState } from 'react';
import { supportLinks } from '../utils/supportLinks.js';

export function SupportLinks({ links, floating = false, onSelect }) {
  return links.map(({ channel, label, href }) => (
    <a
      key={channel}
      id={floating ? `floating-${channel}-btn` : `support-page-${channel === 'whatsapp' ? 'wa' : 'tg'}-btn`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onSelect}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 font-display text-xs font-extrabold text-white shadow-sm transition focus-visible:ring-2 focus-visible:ring-offset-2 ${
        channel === 'whatsapp'
          ? 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-600'
          : 'bg-sky-600 hover:bg-sky-700 focus-visible:ring-sky-600'
      }`}
    >
      <i className={`fa-brands fa-${channel} text-lg`} aria-hidden="true" />
      {label}
      {floating && <i className="fa-solid fa-arrow-up-right-from-square ml-auto text-[10px]" aria-hidden="true" />}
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
        ref={trigger}
        type="button"
        aria-controls="support-options"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-3 font-display text-xs font-extrabold text-white shadow-lg hover:bg-emerald-800"
      >
        <i className="fa-solid fa-headset text-base" aria-hidden="true" />
        Support
        <i className={`fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-up'} text-[10px]`} aria-hidden="true" />
      </button>
      <div id="support-options" hidden={!open} className="w-52 rounded-2xl border border-emerald-100 bg-white p-2 shadow-xl space-y-2">
        <SupportLinks links={links} floating onSelect={closeMenu} />
      </div>
    </div>
  );
}
