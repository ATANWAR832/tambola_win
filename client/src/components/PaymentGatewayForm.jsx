import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { buildUpiPaymentUri, isUpiAddress, readUpiQr } from '../utils/upiPayments.js';

const PROVIDERS = [
  ['Paytm Primary Merchant', 'Paytm Primary Merchant'],
  ['PhonePe Business', 'PhonePe Business'],
  ['BharatPe QR', 'BharatPe QR'],
  ['Direct UPI', 'Direct UPI'],
  ['GPay Merchant', 'GPay Merchant'],
  ['USDT_BEP20', 'USDT (BEP20)'],
];
const INPUT_STYLE = 'w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold';
const LABEL_STYLE = 'block text-[11px] font-extrabold text-amber-900';
const QR_PICKER_STYLE = 'inline-flex cursor-pointer rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60';

export default function PaymentGatewayForm({ merchant, onSave, onCancel }) {
  const [provider, setProvider] = useState(merchant?.provider || PROVIDERS[0][0]);
  const [name, setName] = useState(merchant?.merchant_name || '');
  const [address, setAddress] = useState(merchant?.upi_or_address || '');
  const [apiKey, setApiKey] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  const usdt = provider === 'USDT_BEP20';
  const upiUri = !usdt && isUpiAddress(address) ? buildUpiPaymentUri(address, name) : null;

  useEffect(() => {
    if (!upiUri) return;
    let active = true;
    QRCode.toDataURL(upiUri, { width: 144, margin: 2 })
      .then((src) => {
        if (active) setPreview({ upiUri, src });
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => { active = false; };
  }, [upiUri]);

  async function handleQrImport(e) {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;

    setError('');
    setReading(true);
    try {
      const payment = await readUpiQr(file);
      setAddress(payment.address);
      if (payment.name) setName(payment.name);
    } catch (err) {
      setError(err.message);
    } finally {
      setReading(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave({ provider, merchant_name: name, upi_or_address: address, api_key: apiKey });
      if (!merchant) {
        setName('');
        setAddress('');
        setApiKey('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id="admin-gateway-form" onSubmit={handleSave} className="glass-card rounded-3xl p-4 sm:p-5 space-y-4">
      <h3 className="font-display text-sm font-black text-slate-900">
        {merchant ? 'Edit Payment Gateway' : 'Add Payment Gateway'}
      </h3>
      <fieldset disabled={reading || saving} className={`grid gap-4 ${usdt ? '' : 'lg:grid-cols-[minmax(0,1fr)_11rem]'}`}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL_STYLE} htmlFor="merchant-provider-input">
            Provider
            <select id="merchant-provider-input" value={provider} onChange={(e) => setProvider(e.target.value)} className={`mt-1 ${INPUT_STYLE}`}>
              {merchant && !PROVIDERS.some(([value]) => value === merchant.provider) && (
                <option value={merchant.provider}>{merchant.provider}</option>
              )}
              {PROVIDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={LABEL_STYLE} htmlFor="merchant-name-input">
            Merchant name
            <input id="merchant-name-input" required value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${INPUT_STYLE}`} />
          </label>
          <label className={LABEL_STYLE} htmlFor="merchant-upi-input">
            {usdt ? 'BEP20 wallet address' : 'UPI ID'}
            <input
              id="merchant-upi-input"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={usdt ? '0x…' : 'merchant@bank'}
              className={`mt-1 font-mono ${INPUT_STYLE}`}
            />
          </label>
          <label className={LABEL_STYLE} htmlFor="merchant-apikey-input">
            API key (optional)
            <input
              id="merchant-apikey-input"
              type="password"
              autoComplete="off"
              placeholder={merchant?.api_key_masked || ''}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className={`mt-1 font-mono ${INPUT_STYLE}`}
            />
          </label>
          {!usdt && (
            <div className="sm:col-span-2">
              <div role="group" aria-label="Import UPI QR" className="flex flex-wrap gap-2">
                <div>
                  <input id="merchant-qr-import" type="file" accept="image/*" onChange={handleQrImport} className="peer sr-only" />
                  <label htmlFor="merchant-qr-import" className={QR_PICKER_STYLE}>Upload UPI QR</label>
                </div>
                <div>
                  <input id="merchant-qr-camera" type="file" accept="image/*" capture="environment" onChange={handleQrImport} className="peer sr-only" />
                  <label htmlFor="merchant-qr-camera" className={QR_PICKER_STYLE}>Take QR photo</label>
                </div>
              </div>
              <p className="mt-1 text-[11px] text-slate-600">Scan a payment QR to fill in the UPI ID and merchant name.</p>
            </div>
          )}
        </div>
        {!usdt && (
          <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center">
            <p className="text-xs font-bold text-emerald-900">UPI QR preview</p>
            {upiUri && preview?.upiUri === upiUri ? (
              <img src={preview.src} alt="UPI payment QR preview" width={144} height={144} className="rounded-lg" />
            ) : (
              <p className="text-[11px] text-slate-600">Enter or import a UPI ID to preview the QR.</p>
            )}
          </div>
        )}
      </fieldset>
      {error && <p role="alert" className="text-xs font-semibold text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={reading || saving} className="rounded-xl bg-amber-400 px-4 py-2 font-display text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60">
          {reading ? 'Reading QR…' : saving ? 'Saving…' : merchant ? 'Save Changes' : 'Add Merchant'}
        </button>
        {merchant && (
          <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
