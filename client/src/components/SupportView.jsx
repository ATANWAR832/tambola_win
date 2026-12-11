import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';

export default function SupportView({ settings, addToast }) {
  const [category, setCategory] = useState('Deposit / UTR Issue');
  const [priority, setPriority] = useState('MEDIUM');
  const [refCode, setRefCode] = useState('');
  const [message, setMessage] = useState('');
  const [tickets, setTickets] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const waNumber = settings?.whatsapp_number || '919876543210';

  async function loadTickets() {
    try {
      const res = await api.support.list();
      setTickets(res.tickets);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  useEffect(() => {
    loadTickets();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.support.create({
        category,
        priority,
        ref_code: refCode,
        message,
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setRefCode('');
      setMessage('');
      addToast(`Support ticket ${res.ticket.ticket_number} submitted!`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="view-player-support" className="space-y-5">
      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-black text-xl text-slate-900">
              24/7 Player Support Desk
            </h1>
            <p className="text-xs text-slate-500">
              Need help with a UPI UTR, USDT TxHash, withdrawal, or prize claim? Reach us anytime.
            </p>
          </div>

          <a
            id="support-page-wa-btn"
            href={`https://wa.me/${waNumber}?text=Hello%20Tambola%20Win%20Pro%20Support!`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-extrabold text-xs flex items-center gap-1.5 shadow transition"
          >
            <i className="fa-brands fa-whatsapp text-sm" />
            <span>Instant WhatsApp Desk</span>
          </a>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
              Category
            </label>
            <select
              id="support-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs font-bold"
            >
              <option>Deposit / UTR Issue</option>
              <option>Withdrawal / Payout</option>
              <option>Live Room / Ticket Claim</option>
              <option>Referral / Account</option>
              <option>General</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
              Priority
            </label>
            <select
              id="support-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs font-bold"
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
              UTR / Room / Ticket Ref (Optional)
            </label>
            <input
              id="support-ref-code"
              type="text"
              value={refCode}
              onChange={(e) => setRefCode(e.target.value)}
              placeholder="e.g. UTR42910421 or TWP-LIVE01"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs font-mono font-bold"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
              Describe Your Issue *
            </label>
            <textarea
              id="support-message"
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Explain your request clearly so our support team can resolve it quickly..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs font-semibold outline-none focus:border-emerald-500"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-display font-extrabold text-xs shadow transition disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Support Ticket'}
            </button>
          </div>
        </form>
      </div>

      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-3">
        <h2 className="font-display font-black text-base text-slate-900">Your Support Tickets</h2>
        <div id="player-support-tickets-list" className="space-y-3">
          {tickets.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">
              No support tickets submitted yet.
            </div>
          ) : (
            tickets.map((t) => (
              <div
                key={t.id}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-xs text-emerald-800">
                      {t.ticket_number}
                    </span>
                    <span className="text-xs font-bold text-slate-700">{t.category}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-black">
                      {t.priority}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                      t.status === 'RESOLVED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : t.status === 'IN_PROGRESS'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
                <p className="text-xs text-slate-700">{t.message}</p>
                {t.admin_reply && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <strong>Admin Reply:</strong> {t.admin_reply}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
