import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';
import PaymentGatewayForm from './PaymentGatewayForm.jsx';

const TIER_DEFAULT_PRICES = {
  STARTER: '50',
  SILVER: '100',
  GOLD: '250',
  DIAMOND: '500',
  MEGA_JACKPOT: '1000',
};
const TICKET_PRICES = [10, 30, 50, 100, 200, 250, 300, 400, 500, 1000];

function AdminUsdtPopup({ onDismiss, onOpenFinance }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="admin-usdt-title"
      aria-describedby="admin-usdt-description"
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-xl rounded-3xl border border-amber-300 bg-emerald-950 p-0 text-white shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="relative bg-gradient-to-br from-emerald-950 via-teal-900 to-amber-950 p-5 sm:p-7">
        <button
          type="button"
          aria-label="Dismiss USDT popup"
          onClick={onDismiss}
          className="absolute right-4 top-4 flex size-9 items-center justify-center rounded-xl bg-white/10 text-sm hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
        >
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
        <div className="flex items-start gap-3.5 pr-10 sm:gap-4">
          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-300 font-display text-2xl font-black text-emerald-950 sm:size-12">
            ₮
          </span>
          <div>
            <h2 id="admin-usdt-title" className="font-display text-xl font-black leading-tight sm:text-2xl">
              USDT (BEP20) deposits and withdrawals
            </h2>
            <p id="admin-usdt-description" className="mt-2 text-sm leading-relaxed text-emerald-50">
              Review deposit references, withdrawal quotes, and payout status in the finance queue.
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onOpenFinance('queue')}
            className="rounded-xl bg-amber-300 px-4 py-2.5 font-display text-sm font-extrabold text-emerald-950 hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            View USDT Transactions
          </button>
          <button
            type="button"
            onClick={() => onOpenFinance('gateways')}
            className="rounded-xl border border-white/40 bg-white/10 px-4 py-2.5 font-display text-sm font-extrabold text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            Manage Payment Gateways
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function AdminDashboardView({ currency, onSettingsUpdated, addToast }) {
  const [activeTab, setActiveTab] = useState('rooms');
  const [showUsdtPopup, setShowUsdtPopup] = useState(true);
  const [stats, setStats] = useState({});
  const [rooms, setRooms] = useState([]);
  const [roomAutomation, setRoomAutomation] = useState(null);
  const [savingRoomAutomation, setSavingRoomAutomation] = useState(false);
  const [users, setUsers] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [selectedMerchants, setSelectedMerchants] = useState({});
  const [transactions, setTransactions] = useState([]);
  const [supportTickets, setSupportTickets] = useState([]);
  const [settings, setSettings] = useState({
    whatsapp_enabled: true,
    whatsapp_number: '919876543210',
    telegram_enabled: true,
    telegram_handle: 'tambola_pro',
    mega_jackpot_text: 'Daily 5Cr Pool is Active',
  });

  // Room creation state
  const [newTitle, setNewTitle] = useState('');
  const [newTier, setNewTier] = useState('SILVER');
  const [newTicketPrice, setNewTicketPrice] = useState('100');
  const [newMaxTickets, setNewMaxTickets] = useState('600');
  const [newMins, setNewMins] = useState('5');
  const [newDrawInterval, setNewDrawInterval] = useState('6');
  const [roomTitles, setRoomTitles] = useState({});

  // Users search & custom balance adjust state
  const [userSearch, setUserSearch] = useState('');
  const [adjustDrafts, setAdjustDrafts] = useState({});

  // Finance filter & merchant creation state
  const [txnFilter, setTxnFilter] = useState('ALL');
  const [usdtOnly, setUsdtOnly] = useState(false);
  const financeQueueRef = useRef(null);
  const gatewaysRef = useRef(null);
  const gatewayFormRef = useRef(null);
  const financeScrollTarget = useRef(null);
  const [editingMerchant, setEditingMerchant] = useState(null);

  // Support filter & reply drafts
  const [supportFilter, setSupportFilter] = useState('ALL');
  const [replyDrafts, setReplyDrafts] = useState({});

  async function loadAll() {
    try {
      const [ov, rm, us, fin, sup, cfg] = await Promise.all([
        api.admin.overview(),
        api.admin.getRooms(),
        api.admin.getUsers(),
        api.admin.getFinance(),
        api.admin.getSupport(),
        api.admin.getSettings(),
      ]);
      setStats(ov.stats);
      setRooms(rm.rooms);
      setRoomAutomation(rm.automation);
      setUsers(us.users);
      setMerchants(fin.merchants);
      setSelectedMerchants(fin.selected_merchants || {});
      setTransactions(fin.transactions);
      setSupportTickets(sup.tickets);
      setSettings(cfg.settings);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (activeTab !== 'finance' || !financeScrollTarget.current) return;
    const target = financeScrollTarget.current === 'queue' ? financeQueueRef : gatewaysRef;
    financeScrollTarget.current = null;
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: 'start' });
  }, [activeTab]);

  useEffect(() => {
    if (!editingMerchant || activeTab !== 'finance') return;
    gatewayFormRef.current?.querySelector('#merchant-upi-input')?.focus({ preventScroll: true });
    gatewayFormRef.current?.scrollIntoView({ block: 'start' });
  }, [activeTab, editingMerchant]);

  function openFinance(target) {
    financeScrollTarget.current = target;
    setShowUsdtPopup(false);
    setTxnFilter('ALL');
    setUsdtOnly(target === 'queue');
    setActiveTab('finance');
  }

  const automaticRoomsEnabled = roomAutomation?.enabled === true;
  useEffect(() => {
    if (!automaticRoomsEnabled || activeTab !== 'rooms') return;

    let active = true;
    let timer;
    async function refreshRooms() {
      try {
        const { rooms: currentRooms, automation } = await api.admin.getRooms();
        if (active) {
          setRooms(currentRooms);
          setRoomAutomation(automation);
        }
      } catch {
        // Keep showing the most recent room list while the API reconnects.
      } finally {
        if (active) timer = window.setTimeout(refreshRooms, 5000);
      }
    }
    timer = window.setTimeout(refreshRooms, 5000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeTab, automaticRoomsEnabled]);

  async function handleRoomAutomation() {
    setSavingRoomAutomation(true);
    try {
      const { automation } = await api.admin.setRoomAutomation(!automaticRoomsEnabled);
      setRoomAutomation(automation);
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingRoomAutomation(false);
    }
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    try {
      await api.admin.createRoom({
        title: newTitle,
        tier: newTier,
        ticket_price: Number(newTicketPrice),
        max_tickets: Number(newMaxTickets),
        starts_in_mins: Number(newMins),
        draw_interval_sec: Number(newDrawInterval),
      });
      setNewTitle('');
      addToast('Contest room launched!', 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function saveRoom(roomId, changes) {
    const { room } = await api.admin.updateRoom(roomId, changes);
    setRooms((current) => current.map((item) => item.id === roomId ? { ...item, ...room } : item));
  }

  async function handleRenameRoom(e, roomId) {
    e.preventDefault();
    try {
      await saveRoom(roomId, { title: roomTitles[roomId] });
      setRoomTitles((current) => {
        const titles = { ...current };
        delete titles[roomId];
        return titles;
      });
      addToast('Contest title saved.', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handlePoolSettings(e, roomId) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const capacity = fields.get('capacity');
    const startDelay = fields.get('start_delay');
    if (!capacity && !startDelay) {
      addToast('Enter a new ticket capacity or start delay.', 'error');
      return;
    }
    try {
      await saveRoom(roomId, {
        max_tickets: capacity ? Number(capacity) : undefined,
        starts_in_mins: startDelay ? Number(startDelay) : undefined,
      });
      form.reset();
      addToast('Contest settings saved.', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleRoomAction(roomId, action) {
    try {
      await api.admin.roomAction(roomId, action);
      addToast(`Room action ${action} executed.`, 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDeleteRoom(roomId) {
    try {
      await api.admin.deleteRoom(roomId);
      addToast('Room deleted.', 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleToggleUserStatus(user) {
    const next = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await api.admin.toggleUserStatus(user.id, next);
      addToast(`${user.full_name} marked ${next}.`, 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleCustomAdjust(user) {
    const draft = adjustDrafts[user.id] || { bucket: 'DEPOSIT', amount: '500' };
    const amt = Number(draft.amount);
    if (!Number.isFinite(amt) || amt === 0) {
      addToast('Enter a non-zero numeric adjustment amount.', 'warning');
      return;
    }
    try {
      await api.admin.adjustWallet(user.id, {
        bucket: draft.bucket,
        amount: amt,
        note: 'Admin panel adjustment',
      });
      addToast(`Adjusted ${user.full_name} ${draft.bucket} balance by ₹${amt}.`, 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleSaveMerchant(details) {
    if (editingMerchant) {
      await api.admin.updateMerchant(editingMerchant.id, details);
      setEditingMerchant(null);
    } else {
      await api.admin.createMerchant(details);
    }
    addToast('Payment gateway saved.', 'success');
    await loadAll();
  }

  async function handleSelectMerchant(merchantId) {
    try {
      const { merchant } = await api.admin.selectMerchant(merchantId);
      addToast(`${merchant.merchant_name} is selected for deposits.`, 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleToggleMerchant(merchantId) {
    try {
      await api.admin.toggleMerchant(merchantId);
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleDeleteMerchant(merchantId) {
    try {
      await api.admin.deleteMerchant(merchantId);
      if (editingMerchant?.id === merchantId) setEditingMerchant(null);
      addToast('Merchant removed.', 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleTxnDecision(txnId, decision) {
    try {
      await api.admin.decideTransaction(txnId, decision);
      const action = { APPROVE: 'approved', REJECT: 'rejected', MARK_PAID: 'marked paid' };
      addToast(`Transaction #${txnId} ${action[decision]}.`, 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleUpdateSupport(ticketId, status) {
    try {
      await api.admin.updateSupport(ticketId, {
        status,
        admin_reply: replyDrafts[ticketId] || '',
      });
      addToast('Support ticket updated.', 'success');
      await loadAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleSaveSettings(nextSettings) {
    try {
      const res = await api.admin.updateSettings(nextSettings);
      setSettings(res.settings);
      onSettingsUpdated(res.settings);
      addToast('Platform settings saved!', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.full_name?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.mobile?.includes(q) ||
      u.referral_code?.toLowerCase().includes(q)
    );
  });

  const filteredTxns = transactions.filter((txn) =>
    (txnFilter === 'ALL' || txn.status === txnFilter) && (!usdtOnly || txn.rail === 'USDT_BEP20')
  );

  const filteredSupport = supportTickets.filter((t) =>
    supportFilter === 'ALL' ? true : t.status === supportFilter
  );

  const tabs = [
    { id: 'rooms', label: 'Contest Pools', icon: 'fa-dice' },
    { id: 'users', label: 'Players & Wallets', icon: 'fa-users' },
    { id: 'finance', label: 'Gateways & Payouts', icon: 'fa-indian-rupee-sign' },
    { id: 'support', label: 'Support Desk', icon: 'fa-headset' },
    { id: 'settings', label: 'Settings', icon: 'fa-sliders' },
  ];

  return (
    <section id="view-admin-dashboard" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-black text-2xl text-slate-900">
            Tambola Win Pro Operations
          </h1>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-display font-extrabold text-slate-800 shadow-sm flex items-center gap-1.5"
        >
          <i className="fa-solid fa-rotate" />
          <span>Refresh Live Data</span>
        </button>
        {showUsdtPopup && (
          <AdminUsdtPopup onDismiss={() => setShowUsdtPopup(false)} onOpenFinance={openFinance} />
        )}
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          { label: 'Total Players', value: stats.total_users ?? 0 },
          { label: 'Live Rooms', value: stats.live_rooms ?? 0 },
          { label: 'Tickets Sold', value: stats.total_tickets_sold ?? 0 },
          { label: 'Prizes Paid', value: formatMoney(stats.total_prize_payouts ?? 0, currency) },
          { label: 'Pending Deposits', value: stats.pending_deposits ?? 0 },
          { label: 'Pending Withdrawals', value: stats.pending_withdrawals ?? 0 },
          { label: 'Open Support', value: stats.open_support_tickets ?? 0 },
        ].map((card) => (
          <div key={card.label} className="glass-card rounded-2xl p-4">
            <div className="text-[10px] font-extrabold text-slate-500 uppercase">{card.label}</div>
            <div className="font-display font-black text-xl text-slate-900 mt-1">{card.value}</div>
          </div>
        ))}
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-display font-extrabold transition flex items-center gap-1.5 ${
              activeTab === t.id
                ? 'bg-slate-900 text-white shadow'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <i className={`fa-solid ${t.icon}`} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ROOMS TAB */}
      {activeTab === 'rooms' && (
        <div id="admin-tab-rooms" className="space-y-5">
          {roomAutomation && (
            <section
              aria-labelledby="automatic-rooms-heading"
              className="glass-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5"
            >
              <div className="space-y-1">
                <h2 id="automatic-rooms-heading" className="font-display text-sm font-black text-slate-900">
                  Automatic rooms
                </h2>
                <p className="text-xs text-slate-600">
                  Each room starts {roomAutomation.starts_in_mins} minutes after it is created.
                  The next room is created when the current automatic room finishes.
                </p>
                <p className="text-xs font-semibold text-slate-700">
                  {roomAutomation.title} · {formatMoney(roomAutomation.ticket_price, 'INR')} per ticket · {roomAutomation.max_tickets} tickets
                </p>
              </div>
              <button
                type="button"
                onClick={handleRoomAutomation}
                disabled={savingRoomAutomation}
                className={`rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-60 ${
                  automaticRoomsEnabled ? 'bg-slate-100 text-slate-800' : 'bg-emerald-600 text-white'
                }`}
              >
                {automaticRoomsEnabled ? 'Disable automatic rooms' : 'Enable automatic rooms'}
              </button>
            </section>
          )}
          <form
            onSubmit={handleCreateRoom}
            className="glass-card rounded-3xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
          >
            <h2 className="sm:col-span-6 font-display text-sm font-black text-slate-900">
              Create Contest Pool
            </h2>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-extrabold text-emerald-800 uppercase mb-1">
                Room Title *
              </label>
              <input
                id="admin-new-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Midnight 600-Player Cash Bash"
                className="w-full px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
              />
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-emerald-800 uppercase mb-1">
                Tier
              </label>
              <select
                id="admin-new-tier"
                value={newTier}
                onChange={(e) => {
                  const t = e.target.value;
                  setNewTier(t);
                  setNewTicketPrice(TIER_DEFAULT_PRICES[t] || '100');
                }}
                className="w-full px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
              >
                <option value="STARTER">STARTER</option>
                <option value="SILVER">SILVER</option>
                <option value="GOLD">GOLD</option>
                <option value="DIAMOND">DIAMOND</option>
                <option value="MEGA_JACKPOT">MEGA JACKPOT</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-emerald-800 uppercase mb-1">
                Price (₹) &amp; Cap
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newTicketPrice}
                  onChange={(e) => setNewTicketPrice(e.target.value)}
                  aria-label="Ticket Price INR"
                  className="w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
                >
                  {TICKET_PRICES.map((price) => (
                    <option key={price} value={price}>{formatMoney(price, 'INR')}</option>
                  ))}
                </select>
                <input
                  id="admin-new-maxtickets"
                  type="number"
                  min={10}
                  max={600}
                  required
                  value={newMaxTickets}
                  onChange={(e) => setNewMaxTickets(e.target.value)}
                  aria-label="Max Tickets"
                  className="w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-emerald-800 uppercase mb-1">
                Start (m) / Sec
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="admin-new-mins"
                  type="number"
                  min={1}
                  max={60}
                  required
                  value={newMins}
                  onChange={(e) => setNewMins(e.target.value)}
                  aria-label="Starts in minutes"
                  className="w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
                />
                <input
                  type="number"
                  min={2}
                  value={newDrawInterval}
                  onChange={(e) => setNewDrawInterval(e.target.value)}
                  aria-label="Draw interval seconds"
                  className="w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold"
                />
              </div>
            </div>

            <button
              type="submit"
              className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow"
            >
              + Launch Room
            </button>
          </form>

          <div id="admin-rooms-list" className="space-y-3">
            {rooms.map((r) => (
              <div
                key={r.id}
                className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-black text-emerald-800">
                      {r.room_code}
                    </span>
                    {r.auto_created && (
                      <span className="text-[10px] font-bold text-emerald-800">Automatic</span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        r.status === 'LIVE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.status === 'UPCOMING'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {r.status}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      {r.tier} • {formatMoney(r.ticket_price, currency)}/ticket • {r.tickets_sold}/
                      {r.max_tickets} sold
                    </span>
                  </div>
                  <form onSubmit={(e) => handleRenameRoom(e, r.id)} className="flex flex-wrap gap-2 pt-1">
                    <input
                      aria-label={`Title for contest ${r.room_code}`}
                      value={roomTitles[r.id] ?? r.title}
                      minLength={3}
                      required
                      onChange={(e) => setRoomTitles((current) => ({ ...current, [r.id]: e.target.value }))}
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900"
                    />
                    <button
                      type="submit"
                      disabled={!roomTitles[r.id]?.trim() || roomTitles[r.id].trim() === r.title}
                      className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Save Title
                    </button>
                  </form>
                  <div className="text-[11px] font-semibold text-slate-600">
                    Current Ball: <strong>{r.current_ball || '--'}</strong> (
                    {(r.called_numbers || []).length}/90 called) • Claims:{' '}
                    <strong>{r.claims_count ?? 0}</strong> • Pool:{' '}
                    <strong>{formatMoney(r.prize_pool, currency)}</strong>
                  </div>
                  {r.status === 'UPCOMING' && (
                    <p className="text-[11px] text-slate-600">
                      Scheduled for {new Date(r.starts_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  )}
                  {r.status !== 'COMPLETED' && (
                    <form onSubmit={(e) => handlePoolSettings(e, r.id)} className="flex flex-wrap items-end gap-2 pt-2">
                      <label className="text-[11px] font-bold text-slate-700">
                        Ticket capacity
                        <input
                          name="capacity"
                          type="number"
                          min={Math.max(10, r.tickets_sold)}
                          max={600}
                          placeholder={String(r.max_tickets)}
                          className="mt-1 block w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                        />
                      </label>
                      {r.status === 'UPCOMING' && (
                        <label className="text-[11px] font-bold text-slate-700">
                          Start in minutes
                          <input
                            name="start_delay"
                            type="number"
                            min={1}
                            max={60}
                            placeholder="1–60"
                            className="mt-1 block w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                          />
                        </label>
                      )}
                      <button type="submit" className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800">
                        Save Pool Settings
                      </button>
                    </form>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRoomAction(r.id, 'START')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    Start / Live
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRoomAction(r.id, 'PAUSE')}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold"
                  >
                    Pause
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRoomAction(r.id, 'CALL_NEXT')}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Call Next Ball
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRoomAction(r.id, 'COMPLETE')}
                    className="px-3 py-1.5 rounded-xl bg-indigo-100 text-indigo-800 text-xs font-bold"
                  >
                    Complete
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRoomAction(r.id, 'RESET')}
                    className="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-800 text-xs font-bold"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRoom(r.id)}
                    className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 text-xs font-bold"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* USERS TAB */}
      {activeTab === 'users' && (
        <div id="admin-tab-users" className="space-y-4">
          <div className="glass-card rounded-2xl p-3.5 flex items-center gap-2">
            <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search players by name, email, mobile, or referral code..."
              className="w-full bg-transparent text-xs font-semibold outline-none"
            />
          </div>

          <div id="admin-users-list" className="space-y-3">
            {filteredUsers.map((u) => {
              const draft = adjustDrafts[u.id] || { bucket: 'DEPOSIT', amount: '500' };
              return (
                <div
                  key={u.id}
                  className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-black text-sm text-slate-900">
                        {u.full_name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          u.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {u.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {u.email} • {u.country_code} {u.mobile} • Ref: {u.referral_code}
                    </div>
                    <div className="text-xs font-bold text-emerald-800 mt-1">
                      Deposit: {formatMoney(u.deposit_balance, currency)} • Winnings:{' '}
                      {formatMoney(u.winning_balance, currency)} • Tickets: {u.tickets_count} •
                      Referrals: {u.referrals_count}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Balance bucket for ${u.full_name}`}
                      value={draft.bucket}
                      onChange={(e) =>
                        setAdjustDrafts((prev) => ({
                          ...prev,
                          [u.id]: { ...draft, bucket: e.target.value },
                        }))
                      }
                      className="px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold"
                    >
                      <option value="DEPOSIT">Deposit</option>
                      <option value="WINNING">Winning</option>
                    </select>
                    <input
                      type="number"
                      aria-label={`Adjustment amount for ${u.full_name}`}
                      value={draft.amount}
                      onChange={(e) =>
                        setAdjustDrafts((prev) => ({
                          ...prev,
                          [u.id]: { ...draft, amount: e.target.value },
                        }))
                      }
                      className="w-24 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handleCustomAdjust(u)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                    >
                      Apply ₹
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleUserStatus(u)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
                    >
                      {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FINANCE TAB */}
      {activeTab === 'finance' && (
        <div id="admin-tab-finance" className="space-y-5">
          <div ref={gatewayFormRef} className="scroll-mt-24">
            <PaymentGatewayForm
              key={editingMerchant?.id ?? 'new'}
              merchant={editingMerchant}
              onSave={handleSaveMerchant}
              onCancel={() => setEditingMerchant(null)}
            />
          </div>

          <section
            ref={gatewaysRef}
            tabIndex={-1}
            aria-labelledby="admin-payment-gateways-heading"
            className="glass-card scroll-mt-24 rounded-3xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="admin-payment-gateways-heading" className="font-display font-black text-sm text-slate-900">
                Payment Gateways
              </h3>
              <button
                type="button"
                onClick={() => handleSelectMerchant()}
                disabled={merchants.filter((m) => m.is_active && m.provider !== 'USDT_BEP20').length < 2}
                className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Rotate UPI Gateway
              </button>
            </div>
            <div id="admin-merchants-list" className="space-y-2">
              {merchants.map((m) => {
                const rail = m.provider === 'USDT_BEP20' ? 'usdt' : 'upi';
                const selected = m.id === selectedMerchants[rail];
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <strong>{m.provider}</strong> ({m.merchant_name}) —{' '}
                    <span className="break-all font-mono text-emerald-800">{m.upi_or_address}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Edit ${m.merchant_name}`}
                        onClick={() => setEditingMerchant(m)}
                        className="rounded-lg bg-slate-200 px-2.5 py-1 font-bold text-slate-800 hover:bg-slate-300"
                      >
                        Edit
                      </button>
                      {selected ? (
                        <span className="rounded-lg bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900">
                          Selected for {rail.toUpperCase()} deposits
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectMerchant(m.id)}
                          disabled={!m.is_active}
                          className="rounded-lg bg-indigo-100 px-2.5 py-1 font-bold text-indigo-800 disabled:opacity-50"
                        >
                          Select for deposits
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleMerchant(m.id)}
                        className={`px-3 py-1 rounded-lg font-extrabold ${
                          m.is_active
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {m.is_active ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMerchant(m.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 font-bold"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            ref={financeQueueRef}
            tabIndex={-1}
            aria-labelledby="admin-finance-queue-heading"
            className="glass-card scroll-mt-24 rounded-3xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id="admin-finance-queue-heading" className="font-display font-black text-sm text-slate-900">
                Deposit &amp; Withdrawal Queue
              </h3>
              <button
                type="button"
                aria-pressed={usdtOnly}
                onClick={() => setUsdtOnly((current) => !current)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                  usdtOnly
                    ? 'border-emerald-300 bg-emerald-100 text-emerald-950'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                USDT only
              </button>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Transaction status">
                {['ALL', 'PENDING', 'APPROVED', 'COMPLETED', 'REJECTED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTxnFilter(st)}
                    aria-pressed={txnFilter === st}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${
                      txnFilter === st
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div id="admin-transactions-list" className="space-y-2">
              {filteredTxns.length === 0 && (
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  {usdtOnly ? 'No recent USDT transactions match this view.' : 'No recent transactions match this view.'}
                </p>
              )}
              {filteredTxns.map((t) => (
                <div
                  key={t.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      #{t.id} • {t.txn_type} ({t.rail}) — {t.usdt_quote
                        ? formatMoney(t.amount, 'INR', 2)
                        : formatMoney(t.amount, currency)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {t.full_name} ({t.email}) • Ref/Dest:{' '}
                      <span className="font-mono">{t.reference_code || t.destination || '-'}</span>
                    </div>
                    {t.usdt_quote && (
                      <div className="text-[11px] font-semibold text-slate-700">
                        Payout {t.usdt_quote.net_usdt} USDT · Fee {t.usdt_quote.fee_usdt} USDT
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black ${
                        t.status === 'APPROVED' || t.status === 'COMPLETED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : t.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {t.status}
                    </span>
                    {t.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTxnDecision(t.id, 'APPROVE')}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTxnDecision(t.id, 'REJECT')}
                          className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {t.txn_type === 'WITHDRAWAL' && t.status === 'APPROVED' && (
                      <button
                        type="button"
                        onClick={() => handleTxnDecision(t.id, 'MARK_PAID')}
                        className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold"
                      >
                        Mark Paid
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SUPPORT TAB */}
      {activeTab === 'support' && (
        <div id="admin-tab-support" className="space-y-3">
          <div className="flex gap-1.5">
            {['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setSupportFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold ${
                  supportFilter === st
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div id="admin-support-list" className="space-y-3">
            {filteredSupport.length === 0 ? (
              <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-500">
                No support tickets match this filter.
              </div>
            ) : (
              filteredSupport.map((t) => (
                <div key={t.id} className="glass-card rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="font-mono text-emerald-800">{t.ticket_number}</strong> •{' '}
                      <strong>{t.full_name}</strong> ({t.email}) • {t.category} [{t.priority}]
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 font-black text-[10px]">
                      {t.status}
                    </span>
                  </div>
                  <p className="text-slate-700">{t.message}</p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={replyDrafts[t.id] ?? t.admin_reply ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                      }
                      placeholder="Write admin reply..."
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdateSupport(t.id, 'IN_PROGRESS')}
                      className="px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold"
                    >
                      Reply &amp; In Progress
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateSupport(t.id, 'RESOLVED')}
                      className="px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold"
                    >
                      Resolve
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div id="admin-tab-settings" className="glass-card rounded-3xl p-5 space-y-4">
          <h3 className="font-display font-black text-base text-slate-900">
            Support Widgets &amp; Platform Banner Settings
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                WhatsApp Support Number (with country code)
              </label>
              <input
                id="admin-wa-number-input"
                type="text"
                value={settings.whatsapp_number || ''}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, whatsapp_number: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-mono font-bold"
              />
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Telegram Handle
              </label>
              <input
                id="admin-tg-handle-input"
                type="text"
                value={settings.telegram_handle || ''}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, telegram_handle: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-mono font-bold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Hero Mega Jackpot Text
              </label>
              <input
                type="text"
                value={settings.mega_jackpot_text || ''}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, mega_jackpot_text: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              id="btn-toggle-whatsapp"
              type="button"
              onClick={() =>
                handleSaveSettings({
                  ...settings,
                  whatsapp_enabled: !settings.whatsapp_enabled,
                })
              }
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
            >
              WhatsApp Widget: {settings.whatsapp_enabled ? 'ENABLED' : 'DISABLED'}
            </button>

            <button
              id="btn-toggle-telegram"
              type="button"
              onClick={() =>
                handleSaveSettings({
                  ...settings,
                  telegram_enabled: !settings.telegram_enabled,
                })
              }
              className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold"
            >
              Telegram Widget: {settings.telegram_enabled ? 'ENABLED' : 'DISABLED'}
            </button>

            <button
              type="button"
              onClick={() => handleSaveSettings(settings)}
              className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold"
            >
              Save Text Settings
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
