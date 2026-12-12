import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminRefresh } from '../src/utils/adminRefresh.js';

const keys = ['overview', 'rooms', 'users', 'support', 'finance', 'settings'];

function dashboard(fail = () => null) {
  const calls = {};
  const results = {};
  const busy = [];
  let active = 0;
  let peak = 0;
  const readers = Object.fromEntries(keys.map((key) => [key, async () => {
    calls[key] = (calls[key] || 0) + 1;
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    const error = fail(key, calls[key]);
    if (error) throw error;
  }]));
  const refresh = createAdminRefresh(readers, {
    onBusy: (value) => busy.push(value),
    onResult: (key, error) => { results[key] = error || 'ok'; },
    wait: async () => {},
  });
  return { refresh, calls, results, busy, peak: () => peak };
}

test('repeated clicks and polling share a single refresh with at most two reads in flight', async () => {
  const { refresh, calls, busy, peak } = dashboard();
  const first = refresh('manual');
  assert.equal(refresh('manual'), first);
  assert.equal(refresh('poll'), first);
  await first;
  assert.deepEqual(keys.map((key) => calls[key]), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(busy, [true, false]);
  assert.equal(peak(), 2);
});

test('a transient error retries only the failed read and keeps all successful results', async () => {
  const { refresh, results, calls } = dashboard((key, attempt) =>
    key === 'finance' && attempt === 1 ? { status: 503 } : null);
  await refresh('manual');
  assert.equal(calls.finance, 2);
  assert.equal(calls.support, 1);
  assert.ok(keys.every((key) => results[key] === 'ok'));
});

test('permanent errors are isolated, rooms never replay, and a later poll can recover', async () => {
  const errors = {
    rooms: { status: 503 },
    finance: { status: 503, data: { retryable: false } },
    settings: { status: 401 },
    users: { status: 502 },
  };
  const { refresh, results, calls } = dashboard((key) => errors[key]);
  await refresh('manual');
  assert.deepEqual(keys.map((key) => calls[key]), [1, 1, 2, 1, 1, 1]);
  assert.equal(results.support, 'ok');
  assert.equal(results.finance, errors.finance);
  assert.equal(results.rooms, errors.rooms);
  delete errors.rooms;
  await refresh('poll');
  assert.equal(results.rooms, 'ok');
  assert.equal(calls.finance, 1);
});

test('a manual refresh during polling and concurrent writes queue one fresh snapshot', async () => {
  for (const initial of ['poll', 'manual']) {
    const { refresh, calls, peak } = dashboard();
    const first = refresh(initial);
    refresh('manual');
    refresh('afterWrite');
    refresh('afterWrite');
    await first;
    assert.equal(calls.rooms, 2);
    assert.equal(calls.users, initial === 'poll' ? 1 : 2);
    assert.equal(peak(), 2);
  }
});
