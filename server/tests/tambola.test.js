import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrizesConfig,
  generateTambolaTicket,
  isValidTambolaGrid,
  pickNextBall,
  validatePrizeClaim,
} from '../src/utils/tambola.js';
import {
  hashPassword,
  verifyPassword,
} from '../src/utils/crypto.js';
import { calculateRoomFinance, toPaise } from '../src/services/roomFinance.js';

it('allocates all ticket revenue between commission and prizes to the nearest paise', () => {
  const finance = calculateRoomFinance(100, 1);
  assert.equal(finance.merchant_commission, 30);
  assert.equal(finance.prize_pool, 70);
  assert.deepEqual(finance.prizes_config.map((prize) => prize.payout_per_winner), [20, 12, 7, 7, 7, 6, 5, 6]);
  for (let paise = 0; paise < 500; paise += 1) {
    const split = calculateRoomFinance(paise / 100, 1);
    const distributed = split.prizes_config.reduce((sum, prize) => sum + toPaise(prize.payout_per_winner), 0);
    assert.equal(distributed, toPaise(split.prize_pool));
    assert.equal(distributed + toPaise(split.merchant_commission), paise);
  }
});

describe('Tambola Ticket Generator & Claim Validator', () => {
  it('generates 500 valid 3x9 Indian Tambola tickets obeying all invariants', () => {
    for (let i = 0; i < 500; i += 1) {
      const grid = generateTambolaTicket();
      assert.equal(isValidTambolaGrid(grid), true, `Ticket ${i} failed validation`);
    }
  });

  it('validates Early Five, Top/Middle/Bottom Lines, and Full House accurately', () => {
    const grid = generateTambolaTicket();
    const topNums = grid[0].filter((n) => n !== null);
    const midNums = grid[1].filter((n) => n !== null);
    const botNums = grid[2].filter((n) => n !== null);
    const allNums = [...topNums, ...midNums, ...botNums];

    assert.equal(validatePrizeClaim(grid, topNums.slice(0, 4), 'EARLY_FIVE'), false);
    assert.equal(validatePrizeClaim(grid, topNums, 'EARLY_FIVE'), true);
    assert.equal(validatePrizeClaim(grid, topNums, 'TOP_LINE'), true);
    assert.equal(validatePrizeClaim(grid, topNums, 'MIDDLE_LINE'), false);
    assert.equal(validatePrizeClaim(grid, midNums, 'MIDDLE_LINE'), true);
    assert.equal(validatePrizeClaim(grid, botNums, 'BOTTOM_LINE'), true);
    assert.equal(validatePrizeClaim(grid, [...topNums, ...midNums], 'FULL_HOUSE'), false);
    assert.equal(validatePrizeClaim(grid, allNums, 'FULL_HOUSE'), true);
  });

  it('picks unique balls 1..90 until exhausted', () => {
    const called = [];
    for (let i = 0; i < 90; i += 1) {
      const next = pickNextBall(called);
      assert.ok(next >= 1 && next <= 90);
      assert.equal(called.includes(next), false);
      called.push(next);
    }
    assert.equal(pickNextBall(called), null);
  });

  it('validates corners, Lucky Star, and the two Full Houses in single-win pools', () => {
    const grid = generateTambolaTicket();
    const [top, middle, bottom] = grid.map((row) => row.filter((number) => number !== null));
    const corners = [top[0], top.at(-1), bottom[0], bottom.at(-1)];
    assert.equal(validatePrizeClaim(grid, corners.slice(0, 3), 'FOUR_CORNERS'), false);
    assert.equal(validatePrizeClaim(grid, corners, 'FOUR_CORNERS'), true);
    assert.equal(validatePrizeClaim(grid, corners, 'LUCKY_STAR'), false);
    assert.equal(validatePrizeClaim(grid, [...corners, middle[2]], 'LUCKY_STAR'), true);
    assert.equal(validatePrizeClaim(grid, [...top, ...middle, ...bottom], 'SECOND_FULL_HOUSE'), true);

    const prizes = buildPrizesConfig(100, 600, { singlePrizePerPlayer: true });
    assert.equal(prizes.length, 8);
    assert.ok(prizes.every((prize) => prize.max_winners === 1));
    assert.equal(prizes.reduce((sum, prize) => sum + Math.round(prize.payout_per_winner * 100), 0), 5_100_000);
    assert.equal(buildPrizesConfig(100, 600).length, 5);
  });
});

describe('Auth Crypto', () => {
  it('hashes and verifies passwords with scrypt', () => {
    const hash = hashPassword('SuperSecret@2026');
    assert.equal(verifyPassword('SuperSecret@2026', hash), true);
    assert.equal(verifyPassword('WrongPass', hash), false);
  });
});
