export const CURRENCIES = {
  INR: { code: 'INR', label: '₹ INR', symbol: '₹', rate: 1, decimals: 0 },
  USD: { code: 'USD', label: '$ USD', symbol: '$', rate: 0.012, decimals: 2 },
  AED: { code: 'AED', label: 'د.إ AED', symbol: 'د.إ ', rate: 0.044, decimals: 2 },
  GBP: { code: 'GBP', label: '£ GBP', symbol: '£', rate: 0.0095, decimals: 2 },
  EUR: { code: 'EUR', label: '€ EUR', symbol: '€', rate: 0.011, decimals: 2 },
};

/**
 * Convert an INR base amount to the chosen display currency and format cleanly.
 */
export function formatMoney(inrAmount, currencyCode = 'INR', forceDecimals = null) {
  const cfg = CURRENCIES[currencyCode] || CURRENCIES.INR;
  const converted = Number(inrAmount || 0) * cfg.rate;
  const decimals = forceDecimals !== null ? forceDecimals : cfg.decimals;
  const formatted = converted.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${cfg.symbol}${formatted}`;
}

export function formatPrizeMoney(inrAmount, currencyCode = 'INR') {
  const hasPaise = currencyCode === 'INR' && Number(inrAmount) % 1 !== 0;
  return formatMoney(inrAmount, currencyCode, hasPaise ? 2 : null);
}
