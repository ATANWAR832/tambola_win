export function isUsdtMerchant(merchant) {
  return merchant.provider === 'USDT_BEP20';
}

export function validateMerchantDetails(details) {
  const merchant = {
    provider: String(details.provider || '').trim(),
    merchant_name: String(details.merchant_name || '').trim(),
    upi_or_address: String(details.upi_or_address || '').trim(),
  };
  if (!merchant.provider || !merchant.merchant_name || !merchant.upi_or_address) {
    return { error: 'Provider, merchant name, and payment destination are required.' };
  }
  if (isUsdtMerchant(merchant)) {
    if (!/^0x[0-9a-f]{40}$/i.test(merchant.upi_or_address)) {
      return { error: 'Enter a valid USDT (BEP20) wallet address.' };
    }
  } else if (!/^[a-z0-9._-]+@[a-z0-9.-]+$/i.test(merchant.upi_or_address)) {
    return { error: 'Enter a valid UPI ID, such as merchant@bank.' };
  }
  return { merchant };
}

export function getActiveMerchants(merchants, config) {
  const active = merchants.filter((merchant) => merchant.is_active);
  const upi = active.filter((merchant) => !isUsdtMerchant(merchant));
  const usdt = active.filter(isUsdtMerchant);
  return {
    upi: upi.find((merchant) => merchant.id === config.active_upi_merchant_id) ?? upi[0] ?? null,
    usdt: usdt.find((merchant) => merchant.id === config.active_usdt_merchant_id) ?? usdt[0] ?? null,
  };
}
