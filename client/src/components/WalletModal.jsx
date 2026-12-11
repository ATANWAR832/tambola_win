import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';

export default function WalletModal({
  open,
  onClose,
  currency,
  onUpdateBalances,
  addToast,
}) {
  const [tab, setTab] = useState('deposit');
  const [rail, setRail] = useState('UPI');
  const [walletData, setWalletData] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Deposit inputs
  const [depositAmount, setDepositAmount] = useState('500');
  const [depositUtr, setDepositUtr] = useState('');

  // Withdraw inputs
  const [withdrawMethod, setWithdrawMethod] = useState('UPI');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawDest, setWithdrawDest] = useState('');

  async function refreshWallet() {
    try {
      const res = await api.wallet.get();
      setWalletData(res);
      onUpdateBalances(res.balances);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  useEffect(() => {
    if (open) {
      refreshWallet();
    }
  }, [open]);

  useEffect(() => {
    const merchant = walletData?.active_upi_merchant;
    if (!merchant?.upi_or_address) return;
    const amtParam = Number(depositAmount) > 0 ? `&am=${Number(depositAmount)}` : '';
    const upiUri = `upi://pay?pa=${encodeURIComponent(merchant.upi_or_address)}&pn=${encodeURIComponent(merchant.merchant_name || 'TambolaWinPro')}${amtParam}&cu=INR`;
    QRCode.toDataURL(upiUri, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [walletData, depositAmount]);

  if (!open) return null;

  const depositBal = walletData?.balances?.deposit_balance ?? 0;
  const winningBal = walletData?.balances?.winning_balance ?? 0;
  const upiMerchant = walletData?.active_upi_merchant;
  const usdtAddr = walletData?.active_usdt_address;

  async function handleDepositSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.wallet.deposit({
        rail,
        amount: Number(depositAmount),
        reference_code: depositUtr,
      });
      addToast(res.message, 'success');
      setDepositUtr('');
      await refreshWallet();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWithdrawSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.wallet.withdraw({
        rail: withdrawMethod,
        amount: Number(withdrawAmount),
        destination: withdrawDest,
      });
      onUpdateBalances(res.balances);
      addToast(res.message, 'success');
      setWithdrawAmount('');
      setWithdrawDest('');
      await refreshWallet();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      id="wallet-modal"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3"
    >
      <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <i className="fa-solid fa-wallet" />
            </div>
            <div>
              <h2 className="font-display font-black text-lg text-slate-900 leading-none">
                TambolaWin Wallet
              </h2>
              <p className="text-[11px] text-slate-500">UPI &amp; USDT (BEP20) Rails</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
            aria-label="Close wallet modal"
          >
            ✕
          </button>
        </div>

        {/* Balance Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
            <div className="text-[10px] font-extrabold text-emerald-700 uppercase">
              Deposit Balance
            </div>
            <div id="modal-deposit-bal" className="font-display font-black text-xl text-slate-900">
              {formatMoney(depositBal, currency)}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
            <div className="text-[10px] font-extrabold text-amber-700 uppercase">
              Winning Balance
            </div>
            <div id="modal-winning-bal" className="font-display font-black text-xl text-slate-900">
              {formatMoney(winningBal, currency)}
            </div>
          </div>
        </div>

        {/* Deposit / Withdraw Switch */}
        <div className="grid grid-cols-2 gap-2">
          <button
            id="wtab-deposit"
            type="button"
            onClick={() => setTab('deposit')}
            className={`py-2.5 rounded-xl font-display font-extrabold text-xs transition ${
              tab === 'deposit'
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Deposit Cash
          </button>
          <button
            id="wtab-withdraw"
            type="button"
            onClick={() => setTab('withdraw')}
            className={`py-2.5 rounded-xl font-display font-extrabold text-xs transition ${
              tab === 'withdraw'
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Withdraw Winnings
          </button>
        </div>

        {tab === 'deposit' ? (
          <form id="wallet-deposit-pane" onSubmit={handleDepositSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                id="rail-btn-upi"
                type="button"
                onClick={() => setRail('UPI')}
                className={`py-2 px-3 rounded-xl font-display font-extrabold text-xs transition ${
                  rail === 'UPI'
                    ? 'bg-emerald-50 border-2 border-emerald-500 text-emerald-900'
                    : 'bg-slate-50 border border-slate-200 text-slate-700'
                }`}
              >
                UPI QR / ID
              </button>
              <button
                id="rail-btn-usdt"
                type="button"
                onClick={() => setRail('USDT_BEP20')}
                className={`py-2 px-3 rounded-xl font-display font-extrabold text-xs transition ${
                  rail === 'USDT_BEP20'
                    ? 'bg-amber-50 border-2 border-amber-500 text-amber-900'
                    : 'bg-slate-50 border border-slate-200 text-slate-700'
                }`}
              >
                USDT (BEP20)
              </button>
            </div>

            {rail === 'UPI' ? (
              <div
                id="deposit-rail-upi-box"
                className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-center space-y-2"
              >
                <span
                  id="active-merchant-provider-display"
                  className="text-[11px] font-extrabold text-emerald-800 uppercase"
                >
                  {upiMerchant?.provider || 'Paytm Primary Merchant'}
                </span>
                {qrDataUrl && (
                  <div className="w-36 h-36 mx-auto bg-white p-1.5 rounded-xl border border-emerald-200">
                    <img
                      id="active-merchant-qr-img"
                      src={qrDataUrl}
                      alt="UPI Deposit QR"
                      className="w-full h-full object-contain rounded-lg"
                    />
                  </div>
                )}
                <span
                  id="active-merchant-upi-display"
                  className="font-mono font-black text-sm text-emerald-900 block"
                >
                  {upiMerchant?.upi_or_address || 'tambolawin@paytm'}
                </span>
              </div>
            ) : (
              <div
                id="deposit-rail-usdt-box"
                className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-2"
              >
                <div className="text-[10px] font-extrabold text-amber-800 uppercase">
                  Send USDT (BEP20 / BSC) Only
                </div>
                <span
                  id="active-usdt-address-display"
                  className="font-mono font-bold text-[11px] text-slate-900 break-all block select-all"
                >
                  {usdtAddr}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(usdtAddr || '');
                    addToast('USDT (BEP20) receiving address copied!', 'success');
                  }}
                  className="px-3 py-1 rounded-xl bg-amber-200 hover:bg-amber-300 text-amber-950 font-display font-extrabold text-[11px] transition"
                >
                  <i className="fa-solid fa-copy mr-1" />
                  Copy BEP20 Address
                </button>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Amount (INR Base) *
              </label>
              <input
                id="deposit-amount-input"
                type="number"
                min={50}
                required
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="e.g. 500"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                {rail === 'UPI' ? '12-Digit UPI UTR Reference *' : 'BEP20 TxHash *'}
              </label>
              <input
                id="deposit-utr-input"
                type="text"
                required
                value={depositUtr}
                onChange={(e) => setDepositUtr(e.target.value)}
                placeholder={rail === 'UPI' ? 'Enter UTR number' : 'Enter 0x... transaction hash'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono font-bold"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-amber-600 text-white font-display font-extrabold text-xs shadow-md disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Deposit Request'}
            </button>
          </form>
        ) : (
          <form id="wallet-withdraw-pane" onSubmit={handleWithdrawSubmit} className="space-y-3">
            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Payout Method
              </label>
              <select
                id="withdraw-method-input"
                value={withdrawMethod}
                onChange={(e) => setWithdrawMethod(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold"
              >
                <option value="UPI">Instant UPI Transfer</option>
                <option value="USDT_BEP20">USDT (BEP20 Wallet)</option>
                <option value="BANK">IMPS / Bank Account</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Withdraw Amount (INR Base, min ₹100) *
              </label>
              <input
                id="withdraw-amount-input"
                type="number"
                min={100}
                required
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder="Enter amount from Winning Balance"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Destination UPI / Wallet / Account *
              </label>
              <input
                id="withdraw-dest-input"
                type="text"
                required
                value={withdrawDest}
                onChange={(e) => setWithdrawDest(e.target.value)}
                placeholder="e.g. winner@upi or 0x..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono font-bold"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-display font-extrabold text-xs shadow-md disabled:opacity-60"
            >
              {submitting ? 'Processing...' : 'Request 24h Guaranteed Payout'}
            </button>
          </form>
        )}

        {/* Recent Wallet History */}
        <div className="pt-2 border-t border-slate-200 space-y-2">
          <div className="text-[11px] font-extrabold text-slate-700 uppercase">
            Recent Wallet Ledger
          </div>
          <div id="modal-wallet-history" className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
            {(walletData?.transactions || []).length === 0 ? (
              <div className="text-slate-400 text-center py-2">No transactions yet.</div>
            ) : (
              walletData.transactions.map((txn) => (
                <div
                  key={txn.id}
                  className="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 truncate">
                      {txn.txn_type.replace('_', ' ')} ({txn.rail})
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {txn.reference_code || txn.destination || txn.admin_note}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display font-black text-slate-900">
                      {formatMoney(txn.amount, currency)}
                    </div>
                    <div
                      className={`text-[9px] font-black uppercase ${
                        txn.status === 'APPROVED' || txn.status === 'COMPLETED'
                          ? 'text-emerald-700'
                          : txn.status === 'REJECTED'
                            ? 'text-rose-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {txn.status}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
