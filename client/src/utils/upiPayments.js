export function isUpiAddress(address) {
  return /^[a-z0-9._-]+@[a-z0-9.-]+$/i.test(address?.trim() || '');
}

export function buildUpiPaymentUri(address, name, amount) {
  const paymentAmount = Number(amount);
  const amountParam = Number.isFinite(paymentAmount) && paymentAmount > 0 ? `&am=${paymentAmount}` : '';
  return `upi://pay?pa=${encodeURIComponent(address.trim())}&pn=${encodeURIComponent(name?.trim() || 'TambolaWinPro')}${amountParam}&cu=INR`;
}

export async function readUpiQr(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Choose a readable image of a UPI payment QR.');
  });
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { default: decodeQr } = await import('jsqr');
    const result = decodeQr(pixels.data, pixels.width, pixels.height);
    let payment;
    try {
      payment = new URL(result?.data);
    } catch {
      throw new Error('Choose a UPI payment QR or enter the UPI ID directly.');
    }
    const addresses = payment?.searchParams.getAll('pa') || [];
    const currency = payment?.searchParams.get('cu');

    if (payment?.protocol !== 'upi:' || payment.hostname !== 'pay'
        || addresses.length !== 1 || !isUpiAddress(addresses[0]) || (currency && currency !== 'INR')) {
      throw new Error('Choose a UPI payment QR or enter the UPI ID directly.');
    }
    return {
      address: addresses[0].trim(),
      name: payment.searchParams.get('pn')?.trim() || '',
    };
  } finally {
    bitmap.close();
  }
}
