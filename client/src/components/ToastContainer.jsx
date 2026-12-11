import React from 'react';

export default function ToastContainer({ toasts, onDismiss }) {
  return (
    <div
      id="toast-container"
      className="fixed top-16 right-4 z-50 space-y-2 max-w-xs w-full pointer-events-none"
    >
      {toasts.map((t) => {
        const tone =
          t.type === 'error'
            ? 'bg-rose-600 text-white border-rose-400'
            : t.type === 'warning'
              ? 'bg-amber-500 text-slate-950 border-amber-300'
              : 'bg-emerald-700 text-white border-emerald-400';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-2xl px-4 py-3 shadow-xl border text-xs font-bold flex items-start justify-between gap-2 transition-all ${tone}`}
          >
            <div className="flex items-start gap-2">
              <i
                className={`fa-solid mt-0.5 ${
                  t.type === 'error'
                    ? 'fa-circle-exclamation'
                    : t.type === 'warning'
                      ? 'fa-triangle-exclamation'
                      : 'fa-circle-check'
                }`}
              />
              <span>{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="opacity-75 hover:opacity-100 leading-none"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
