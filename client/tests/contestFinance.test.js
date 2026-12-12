import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financePeriod, initialFinanceFilter, roomReport } from '../src/utils/contestFinance.js';

const filter = initialFinanceFilter(Date.parse('2024-02-28T18:30:00Z'));
const bounds = (period) => [...new URLSearchParams(period.query).values()];

test('calendar filters use IST through leap days and year boundaries', () => {
  assert.equal(filter.day, '2024-02-29');
  assert.equal(financePeriod(filter).query, '');
  for (const [mode, from, to, duration] of [
    ['day', '2024-02-28', '2024-02-29', '1 day'],
    ['month', '2024-01-31', '2024-02-29', '29 days'],
    ['year', '2023-12-31', '2024-12-31', '366 days'],
  ]) {
    const period = financePeriod({ ...filter, mode });
    assert.deepEqual(bounds(period), [from + 'T18:30:00.000Z', to + 'T18:30:00.000Z']);
    assert.equal(period.duration, duration);
  }
});

test('custom times include the last minute and reject incomplete or reversed ranges', () => {
  const range = { mode: 'custom', from: '2025-12-31T23:59', through: '2026-01-01T00:00' };
  assert.deepEqual(bounds(financePeriod(range)), ['2025-12-31T18:29:00.000Z', '2025-12-31T18:31:00.000Z']);
  assert.equal(financePeriod(range).duration, '2 min');
  assert.equal(financePeriod({ ...range, through: range.from }).duration, '1 min');
  assert.equal(financePeriod({ ...range, through: '' }), null);
  assert.equal(financePeriod({ ...range, through: '2025-12-31T23:58' }), null);
  assert.equal(financePeriod({ mode: 'day', day: '2025-02-29' }), null);
});

test('room totals preserve paise and separate pending, unclaimed and refunded amounts', () => {
  const room = { total_collection: '10.00', merchant_commission: '3', prize_pool: '7', prizes_paid: '1.10', refunded_amount: 0 };
  const report = roomReport([
    { ...room, status: 'LIVE' },
    { ...room, status: 'COMPLETED', prizes_paid: '6.20' },
    { ...room, status: 'CANCELLED', merchant_commission: 0, prize_pool: 0, prizes_paid: 0, refunded_amount: 10 },
  ]);
  assert.deepEqual(report.totals, [30, 6, 14, 7.3, 5.9, 0.8, 10]);
  assert.deepEqual(roomReport([]).totals, [0, 0, 0, 0, 0, 0, 0]);
});
