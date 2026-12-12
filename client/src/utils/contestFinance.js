const MINUTE = 60_000;
const IST_OFFSET = 330 * MINUTE;
const dateTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const periodTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function formatFinanceTime(value) {
  return dateTime.format(new Date(value));
}

export function initialFinanceFilter(now = Date.now()) {
  const day = new Date(now + IST_OFFSET).toISOString().slice(0, 10);
  return {
    mode: 'all', day, month: day.slice(0, 7), year: day.slice(0, 4),
    from: day + 'T00:00', through: day + 'T23:59',
  };
}

function durationLabel(minutes) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  return [
    days && `${days} day${days === 1 ? '' : 's'}`,
    hours && `${hours} hr`,
    minutes % 60 && `${minutes % 60} min`,
  ].filter(Boolean).join(' ');
}

// Native date/time inputs contain wall times without a zone. Use UTC calendar
// arithmetic first, then subtract the IST offset regardless of the browser zone.
export function financePeriod(filter) {
  const { mode, day, month, year, from, through } = filter;
  if (mode === 'all') return { query: '', label: 'All dates' };
  const startText = {
    day: day + 'T00:00', month: month + '-01T00:00', year: year + '-01-01T00:00', custom: from,
  }[mode];
  function readTime(value) {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN;
    const time = Date.parse(value + ':00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 16) === value ? time : NaN;
  }
  const start = readTime(startText);
  if (!Number.isFinite(start)) return null;
  const end = new Date(start);
  if (mode === 'day') end.setUTCDate(end.getUTCDate() + 1);
  if (mode === 'month') end.setUTCMonth(end.getUTCMonth() + 1);
  if (mode === 'year') end.setUTCFullYear(end.getUTCFullYear() + 1);
  // Include the entire final minute, even for records with fractional seconds.
  if (mode === 'custom') end.setTime(readTime(through) + MINUTE);
  if (!(end.getTime() > start)) return null;
  const lower = new Date(start - IST_OFFSET);
  const upper = new Date(end.getTime() - IST_OFFSET);
  if (lower.getUTCFullYear() < 1000 || upper.getUTCFullYear() > 9999) return null;
  return {
    query: new URLSearchParams({ from: lower.toISOString(), to: upper.toISOString() }).toString(),
    label: periodTime.formatRange(lower, new Date(upper.getTime() - MINUTE)),
    duration: durationLabel((upper - lower) / MINUTE),
  };
}

export const FINANCE_COLUMNS = [
  ['total_collection', 'Ticket collection', 'Collection'],
  ['merchant_commission', 'Merchant commission', 'Commission'],
  ['prize_pool', 'Prize pool', 'Prize pool'],
  ['prizes_paid', 'Prizes distributed', 'Paid'],
  ['pending_prizes', 'Pending prizes', 'Pending'],
  ['unclaimed_prizes', 'Unclaimed at close', 'Unclaimed'],
  ['refunded_amount', 'Ticket refunds', 'Refunded'],
];

export function roomReport(rooms) {
  // Sum integer paise so the cards reconcile with the displayed rows.
  const totals = FINANCE_COLUMNS.map(() => 0);
  const rows = rooms.map((room) => {
    const paise = (field) => Math.round(Number(room[field]) * 100);
    const remaining = Math.max(0, paise('prize_pool') - paise('prizes_paid'));
    const amounts = FINANCE_COLUMNS.map(([field], index) => {
      let value;
      if (field === 'pending_prizes') value = ['UPCOMING', 'LIVE', 'PAUSED'].includes(room.status) ? remaining : 0;
      else if (field === 'unclaimed_prizes') value = room.status === 'COMPLETED' ? remaining : 0;
      else value = paise(field);
      totals[index] += value;
      return value / 100;
    });
    return { ...room, amounts };
  });
  return { rows, totals: totals.map((amount) => amount / 100) };
}
