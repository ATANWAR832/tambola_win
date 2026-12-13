import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWinnerTickerItems, formatWinnerDisplayName } from '../src/utils/winnerTicker.js';

test('formats player names compactly for the winner ticker', () => {
  assert.equal(formatWinnerDisplayName('Aarav Sharma'), 'Aarav S.');
  assert.equal(formatWinnerDisplayName('Priya'), 'Priya');
  assert.equal(formatWinnerDisplayName('  '), 'Player');
});

test('places verified live winners first and pads up to 8 items when fewer than 6 exist', () => {
  const items = buildWinnerTickerItems([
    { id: 9, winner_name: 'Neha Verma', prize_label: 'Top Line', payout_amount: 2100 },
  ]);
  assert.equal(items.length, 8);
  assert.equal(items[0].winner_name, 'Neha V.');
  assert.equal(items[0].payout_amount, 2100);
  assert.equal(items[0].is_showcase, false);
  assert.equal(items[1].is_showcase, true);
});

test('uses only live winners once 6 or more real prize claims exist', () => {
  const live = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    winner_name: `Player ${i + 1} Kumar`,
    prize_label: 'Early Five',
    payout_amount: 500 + i * 100,
  }));
  const items = buildWinnerTickerItems(live);
  assert.equal(items.length, 6);
  assert.equal(items.every((item) => item.is_showcase === false), true);
});
