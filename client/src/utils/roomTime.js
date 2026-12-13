export function startDelaySeconds(fields) {
  const parts = ['start_hours', 'start_minutes', 'start_seconds'].map((name) => fields.get(name));
  if (parts.every((part) => !part)) return undefined;

  const [hours, minutes, seconds] = parts.map(Number);
  const total = hours * 3600 + minutes * 60 + seconds;
  if (![hours, minutes, seconds].every((value) => Number.isSafeInteger(value) && value >= 0) || total < 1) {
    throw new Error('Enter whole numbers for a start delay of at least 1 second.');
  }
  if (Date.now() + total * 1000 >= Date.UTC(10000, 0, 1)) {
    throw new Error('Choose a start date before the year 10000.');
  }
  return total;
}

export function formatCountdown(startsAt, nowMs) {
  const total = Math.max(0, Math.ceil((Date.parse(startsAt) - nowMs) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  const parts = hours ? [hours, minutes, seconds] : [minutes, seconds];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}
