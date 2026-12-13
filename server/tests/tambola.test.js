import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateTambolaTicket,
  isValidTambolaGrid,
  pickNextBall,
  validatePrizeClaim,
} from '../src/utils/tambola.js';
import {
  generateTotpCode,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from '../src/utils/crypto.js';
import { calculateReferralCommissionPaise } from '../src/services/roomFinance.js';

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
});

describe('Auth Crypto & TOTP 2FA', () => {
  it('hashes and verifies passwords with scrypt', () => {
    const hash = hashPassword('SuperSecret@2026');
    assert.equal(verifyPassword('SuperSecret@2026', hash), true);
    assert.equal(verifyPassword('WrongPass', hash), false);
  });

  it('generates and verifies 6-digit RFC 6238 TOTP codes', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const code = generateTotpCode(secret, 0);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpCode(secret, code), true);
    assert.equal(verifyTotpCode(secret, '000000'), false);
  });
});

describe('Referral Commission Math', () => {
  it('computes 5% commission in integer paise with half-up rounding', () => {
    assert.equal(calculateReferralCommissionPaise(5000), 250);
    assert.equal(calculateReferralCommissionPaise(10000), 500);
    assert.equal(calculateReferralCommissionPaise(20000), 1000);
    assert.equal(calculateReferralCommissionPaise(10), 1);
    assert.equal(calculateReferralCommissionPaise(9), 0);
    assert.equal(calculateReferralCommissionPaise(0), 0);
    assert.equal(calculateReferralCommissionPaise(-500), 0);
  });
});
