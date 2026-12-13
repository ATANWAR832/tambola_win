import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCountdown, startDelaySeconds } from '../src/utils/roomTime.js';

function delay(hours = '', minutes = '', seconds = '') {
  return startDelaySeconds(new URLSearchParams({
    start_hours: hours, start_minutes: minutes, start_seconds: seconds,
  }));
}

test('any unit can exceed 59 and all three are added together', () => {
  assert.equal(delay('420'), 1_512_000);
  assert.equal(delay('', '420'), 25_200);
  assert.equal(delay('', '', '420'), 420);
  assert.equal(delay('1', '90', '65'), 9_065);
  assert.equal(delay('0', '0', '1'), 1);
});

test('an omitted schedule differs from an invalid or zero delay', () => {
  assert.equal(delay(), undefined);
  assert.equal(startDelaySeconds(new URLSearchParams()), undefined);
  assert.throws(() => delay('0', '0', '0'));
  assert.throws(() => delay('-1', '120'));
  assert.throws(() => delay('', '0.5'));
  assert.throws(() => delay('999999999'));
});

test('countdown preserves total hours and shows zero only at the deadline', () => {
  const start = '2026-12-13T12:00:00.000Z';
  const remaining = (ms) => formatCountdown(start, Date.parse(start) - ms);
  assert.equal(remaining(420 * 3_600_000), '420:00:00');
  assert.equal(remaining(420 * 60_000), '07:00:00');
  assert.equal(remaining(420_000), '07:00');
  assert.equal(remaining(1), '00:01');
  assert.equal(remaining(0), '00:00');
  assert.equal(remaining(-1000), '00:00');
});
