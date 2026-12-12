import React, { useState } from 'react';

export default function FloatingSupport({ settings }) {
  const [telegramOpen, setTelegramOpen] = useState(false);
  const [message, setMessage] = useState('');

  const waEnabled = settings?.whatsapp_enabled !== false;
  const tgEnabled = settings?.telegram_enabled !== false;
  const waNumber = settings?.whatsapp_number || '919876543210';
  const tgHandle = (settings?.telegram_handle || 'tambola_pro').replace(/^@/, '');

  if (!waEnabled && !tgEnabled) return null;

  function handleSendTelegram(e) {
    e.preventDefault();
    const encoded = encodeURIComponent(message.trim() || 'Hello Tambola Win Pro Support!');
    window.open(`https://t.me/${tgHandle}?text=${encoded}`, '_blank', 'noopener,noreferrer');
    setMessage('');
    setTelegramOpen(false);
  }

  return (
    <div id="floating-support" className="fixed bottom-14 sm:bottom-16 right-4 z-40 flex flex-col items-end gap-2">
      {telegramOpen && (
        <form
          id="telegram-ai-popup"
          onSubmit={handleSendTelegram}
          className="w-80 max-w-[calc(100vw-2rem)] bg-white border border-sky-200 rounded-3xl shadow-2xl p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-display font-extrabold text-slate-900">
              <i className="fa-brands fa-telegram text-sky-500 text-base" />
              <span>Direct Telegram Support</span>
            </div>
            <button
              type="button"
              onClick={() => setTelegramOpen(false)}
              className="text-slate-400 hover:text-slate-700 text-xs font-bold"
              aria-label="Close Telegram popup"
            >
              ✕
            </button>
          </div>
          <input
            id="telegram-quick-msg"
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type message for Telegram support..."
            className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-display font-extrabold text-xs shadow"
          >
            Send &amp; Open Telegram Window
          </button>
        </form>
      )}

      <div className="flex items-center gap-2">
        {waEnabled && (
          <a
            id="floating-whatsapp-btn"
            href={`https://wa.me/${waNumber}?text=Hello%20Tambola%20Win%20Pro%20Support!`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="WhatsApp support"
            className="w-10 h-10 sm:w-auto sm:h-auto sm:px-3.5 sm:py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-green-600 text-white font-display font-extrabold text-xs shadow-xl flex items-center justify-center gap-1.5 hover:brightness-105 transition"
          >
            <i className="fa-brands fa-whatsapp text-base" />
            <span className="hidden sm:inline">WhatsApp</span>
          </a>
        )}

        {tgEnabled && (
          <button
            id="floating-telegram-btn"
            type="button"
            onClick={() => setTelegramOpen((prev) => !prev)}
            aria-label="Telegram support"
            aria-expanded={telegramOpen}
            className="w-10 h-10 sm:w-auto sm:h-auto sm:px-3.5 sm:py-2.5 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 text-white font-display font-extrabold text-xs shadow-xl flex items-center justify-center gap-1.5 hover:brightness-105 transition"
          >
            <i className="fa-brands fa-telegram text-base" />
            <span id="floating-telegram-label" className="hidden sm:inline">@{tgHandle}</span>
          </button>
        )}
      </div>
    </div>
  );
}
