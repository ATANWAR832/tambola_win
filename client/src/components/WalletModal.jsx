import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api/client.js';
import { formatMoney } from '../utils/currency.js';
import { buildUpiPaymentUri } from '../utils/upiPayments.js';

function formatWait(ms) {
  const seconds = Math.ceil(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m ${seconds % 60}s`;
}

export default function WalletModal({
  opening,
  onClose,
  currency,
  onUpdateBalances,
  addToast,
}) {
  const open = Boolean(opening);
  const dialogRef = useRef(null);
  const [tab, setTab] = useState('deposit');
  const [rail, setRail] = useState('UPI');
  const [walletSnapshot, setWalletSnapshot] = useState(null);
  const [qrImage, setQrImage] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Deposit inputs
  const [depositAmount, setDepositAmount] = useState('500');
  const [depositUtr, setDepositUtr] = useState('');

  // Withdraw inputs
  const [withdrawMethod, setWithdrawMethod] = useState('UPI');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawDest, setWithdrawDest] = useState('');
  const [now, setNow] = useState(Date.now);
  const [usdtQuote, setUsdtQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteAttempt, setQuoteAttempt] = useState(0);

  const currentSnapshot = walletSnapshot?.opening === opening ? walletSnapshot : null;
  const walletData = currentSnapshot?.data;
  const upiMerchant = walletData?.active_upi_merchant;
  const usdtAddr = walletData?.active_usdt_address;
  const upiUri = upiMerchant
    ? buildUpiPaymentUri(upiMerchant.upi_or_address, upiMerchant.merchant_name, depositAmount)
    : null;
  const qrDataUrl = qrImage?.uri === upiUri ? qrImage.src : '';
  const hasDepositDestination = rail === 'UPI' ? Boolean(upiMerchant) : Boolean(usdtAddr);
  const amountInr = Number(withdrawAmount);
  const upiRules = walletData?.upi_withdrawal;
  const upiUnlockAt = walletData?.upiUnlockAt;
  const upiWaitMs = Math.max(0, (upiUnlockAt ?? now) - now);
  const aboveUpiLimit = upiRules && amountInr > upiRules.limit_inr;
  const methodError = aboveUpiLimit && {
    UPI: upiRules.limit_message,
    BANK: `Choose USDT to withdraw more than ${formatMoney(upiRules.limit_inr, 'INR')}.`,
  }[withdrawMethod];
  const quoteAmountIsValid = Number.isFinite(amountInr) && amountInr >= 100
    && Number(amountInr.toFixed(2)) === amountInr;
  const needsUsdtQuote = open && tab === 'withdraw' && withdrawMethod === 'USDT_BEP20'
    && quoteAmountIsValid;
  const activeQuote = needsUsdtQuote && usdtQuote?.amount_inr === amountInr ? usdtQuote : null;
  const upiLocked = withdrawMethod === 'UPI' && upiWaitMs > 0;
  const payoutReady = withdrawMethod === 'USDT_BEP20' ? Boolean(activeQuote) : Boolean(upiRules) && !upiLocked;
  const canSubmitWithdrawal = payoutReady && !submitting && !methodError;

  async function refreshWallet() {
    try {
      const res = await api.wallet.get();
      const receivedAt = Date.now();
      setNow(receivedAt);
      setWalletSnapshot({
        opening,
        data: { ...res, upiUnlockAt: receivedAt + (res.upi_withdrawal?.remaining_ms ?? 0) },
      });
      onUpdateBalances(res.balances);
    } catch (err) {
      setWalletSnapshot((current) => current?.opening === opening && current?.data
        ? current
        : { opening, error: err.message });
      addToast(err.message, 'error');
    }
  }

  useEffect(() => {
    if (!opening) return;
    if (opening.tab) setTab(opening.tab);
    if (opening.rail) {
      setRail(opening.rail);
      setWithdrawMethod(opening.rail);
    }
    refreshWallet();
  }, [opening]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open || tab !== 'withdraw' || !upiUnlockAt) return;

    setNow(Date.now());
    if (upiUnlockAt <= Date.now()) return;

    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= upiUnlockAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, tab, upiUnlockAt]);

  useEffect(() => {
    setUsdtQuote(null);
    setQuoteError('');
    if (!needsUsdtQuote) return;

    let cancelled = false;
    let timer;
    async function loadQuote() {
      setUsdtQuote(null);
      try {
        const { quote } = await api.wallet.quoteUsdtWithdrawal(amountInr);
        if (cancelled) return;
        setUsdtQuote(quote);
        timer = window.setTimeout(loadQuote, (quote.expires_in_seconds - 5) * 1000);
      } catch (err) {
        if (!cancelled) setQuoteError(err.message);
      }
    }
    timer = window.setTimeout(loadQuote, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [amountInr, needsUsdtQuote, quoteAttempt]);

  useEffect(() => {
    if (!open || !upiUri) return;
    let active = true;
    QRCode.toDataURL(upiUri, { width: 180, margin: 1 })
      .then((src) => { if (active) setQrImage({ uri: upiUri, src }); })
      .catch(() => { if (active) setQrImage(null); });
    return () => { active = false; };
  }, [open, upiUri]);

  if (!open) return null;

  const depositBal = walletData?.balances?.deposit_balance ?? 0;
  const winningBal = walletData?.balances?.winning_balance ?? 0;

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
    if (!canSubmitWithdrawal) return;
    setSubmitting(true);
    try {
      const res = await api.wallet.withdraw({
        rail: withdrawMethod,
        amount: amountInr,
        destination: withdrawDest,
        quote_token: activeQuote?.token,
      });
      onUpdateBalances(res.balances);
      addToast(res.message, 'success');
      setWithdrawAmount('');
      setWithdrawDest('');
      await refreshWallet();
    } catch (err) {
      addToast(err.message, 'error');
      if (withdrawMethod === 'USDT_BEP20' && err.status === 409) {
        setQuoteAttempt((attempt) => attempt + 1);
        await refreshWallet();
      } else if (err.data?.upi_eligibility) {
        await refreshWallet();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id="wallet-modal"
      aria-labelledby="wallet-modal-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100%_-_1.5rem)] max-w-md overflow-visible rounded-3xl bg-transparent p-0 backdrop:bg-slate-950/65 backdrop:backdrop-blur-sm"
    >
      <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <i className="fa-solid fa-wallet" />
            </div>
            <div>
              <h2 id="wallet-modal-title" className="font-display font-black text-lg text-slate-900 leading-none">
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

            {!walletData ? (
              <div role="status" className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                {currentSnapshot?.error ? 'Unable to load deposit details.' : 'Loading deposit details…'}
                {currentSnapshot?.error && (
                  <button type="button" onClick={refreshWallet} className="ml-2 font-bold underline">
                    Retry
                  </button>
                )}
              </div>
            ) : !hasDepositDestination ? (
              <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {rail === 'UPI' ? 'UPI' : 'USDT (BEP20)'} deposits are temporarily unavailable.
              </p>
            ) : rail === 'UPI' ? (
              <div
                id="deposit-rail-upi-box"
                className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-center space-y-2"
              >
                <span
                  id="active-merchant-provider-display"
                  className="text-[11px] font-extrabold text-emerald-800 uppercase"
                >
                  {upiMerchant.provider}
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
                  {upiMerchant.upi_or_address}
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
                    navigator.clipboard?.writeText(usdtAddr);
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
              <label htmlFor="withdraw-method-input" className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Payout Method
              </label>
              <select
                id="withdraw-method-input"
                value={withdrawMethod}
                onChange={(e) => setWithdrawMethod(e.target.value)}
                disabled={submitting}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold"
              >
                <option value="UPI">UPI Transfer</option>
                <option value="USDT_BEP20">USDT (BEP20 Wallet)</option>
                <option value="BANK" disabled={Boolean(aboveUpiLimit)}>IMPS / Bank Account</option>
              </select>
            </div>

            <div>
              <label htmlFor="withdraw-amount-input" className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Withdrawal amount (INR, min ₹100)
              </label>
              <input
                id="withdraw-amount-input"
                type="number"
                min={100}
                step="0.01"
                required
                disabled={submitting}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder="Enter amount from Winning Balance"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold"
              />
            </div>

            {methodError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {methodError}
              </div>
            )}

            {withdrawMethod === 'UPI' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <p role="status" className="font-bold">
                  {!upiRules
                    ? 'Checking UPI eligibility…'
                    : upiWaitMs > 0
                      ? 'UPI withdrawals unlock 24 hours after account creation.'
                      : 'Your account is eligible for UPI withdrawals.'}
                </p>
                {upiWaitMs > 0 && <p>Time remaining <strong>{formatWait(upiWaitMs)}</strong></p>}
                {upiRules && <p>Maximum per request {formatMoney(upiRules.limit_inr, 'INR')}</p>}
              </div>
            )}

            {withdrawMethod === 'USDT_BEP20' && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-950">
                {activeQuote ? (
                  <dl aria-label="USDT withdrawal quote" className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                    <dt>Withdrawal amount</dt>
                    <dd className="text-right font-semibold">{formatMoney(activeQuote.amount_inr, 'INR', 2)}</dd>
                    <dt>Current conversion rate</dt>
                    <dd className="text-right font-semibold">
                      1 USDT = ₹{activeQuote.inr_per_usdt.toLocaleString('en-IN', { maximumFractionDigits: 10 })}
                    </dd>
                    <dt>Equivalent before fees</dt>
                    <dd className="text-right">{activeQuote.gross_usdt} USDT</dd>
                    <dt>Transaction fee</dt>
                    <dd className="text-right">{activeQuote.fee_usdt} USDT</dd>
                    <dt className="mt-1 border-t border-emerald-200 pt-1 font-bold">You receive</dt>
                    <dd className="mt-1 border-t border-emerald-200 pt-1 text-right font-bold">{activeQuote.net_usdt} USDT</dd>
                  </dl>
                ) : needsUsdtQuote ? (
                  <div role="status">
                    {quoteError || 'Getting the current USDT quote…'}
                    {quoteError && (
                      <button
                        type="button"
                        onClick={() => setQuoteAttempt((attempt) => attempt + 1)}
                        className="ml-2 font-bold underline"
                      >
                        Retry quote
                      </button>
                    )}
                  </div>
                ) : (
                  <p>Enter an INR withdrawal amount to get a USDT quote.</p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="withdraw-dest-input" className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                Destination UPI / Wallet / Account *
              </label>
              <input
                id="withdraw-dest-input"
                type="text"
                required
                disabled={submitting}
                value={withdrawDest}
                onChange={(e) => setWithdrawDest(e.target.value)}
                placeholder="e.g. winner@upi or 0x..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono font-bold"
              />
            </div>

            <button
              type="submit"
              disabled={!canSubmitWithdrawal}
              className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-display font-extrabold text-xs shadow-md disabled:opacity-60"
            >
              {submitting ? 'Processing...' : 'Request Withdrawal'}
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
                      {txn.usdt_quote
                        ? formatMoney(txn.amount, 'INR', 2)
                        : formatMoney(txn.amount, currency)}
                    </div>
                    {txn.usdt_quote && <div className="text-[10px]">{txn.usdt_quote.net_usdt} USDT</div>}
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
    </dialog>
  );
}
