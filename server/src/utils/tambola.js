import crypto from 'crypto';

export const PRIZE_DEFINITIONS = [
  { key: 'EARLY_FIVE', label: 'Early Five', share: 0.12, defaultMaxWinners: 5 },
  { key: 'TOP_LINE', label: 'Top Line', share: 0.14, defaultMaxWinners: 4 },
  { key: 'MIDDLE_LINE', label: 'Middle Line', share: 0.14, defaultMaxWinners: 4 },
  { key: 'BOTTOM_LINE', label: 'Bottom Line', share: 0.14, defaultMaxWinners: 4 },
  { key: 'FULL_HOUSE', label: 'Full House', share: 0.46, defaultMaxWinners: 3 },
];

const SINGLE_WIN_PRIZES = [
  { key: 'FULL_HOUSE', label: '1st Full House', share: 0.30 },
  { key: 'SECOND_FULL_HOUSE', label: '2nd Full House', share: 0.16 },
  { key: 'TOP_LINE', label: 'Top Line', share: 0.10 },
  { key: 'MIDDLE_LINE', label: 'Middle Line', share: 0.10 },
  { key: 'BOTTOM_LINE', label: 'Bottom Line', share: 0.10 },
  { key: 'FOUR_CORNERS', label: 'Four Corners', share: 0.08 },
  { key: 'EARLY_FIVE', label: 'Early Five', share: 0.09 },
  { key: 'LUCKY_STAR', label: 'Lucky Star', share: 0.07 },
];

export const TIER_DEFAULTS = {
  STARTER: { label: 'Starter Pool', defaultPrice: 50, defaultMaxTickets: 600 },
  SILVER: { label: 'Silver Arena', defaultPrice: 100, defaultMaxTickets: 600 },
  GOLD: { label: 'Gold Cash Pool', defaultPrice: 250, defaultMaxTickets: 600 },
  DIAMOND: { label: 'Diamond Elite', defaultPrice: 500, defaultMaxTickets: 600 },
  MEGA_JACKPOT: { label: 'Mega Jackpot 5Cr', defaultPrice: 1000, defaultMaxTickets: 600 },
};

export function minimumTicketsToStart(capacity) {
  return Math.ceil(capacity / 2);
}

/**
 * Return inclusive [min, max] bounds for a 0-indexed Tambola column (0..8).
 */
export function getColumnBounds(colIndex) {
  if (colIndex === 0) return [1, 9];
  if (colIndex === 8) return [80, 90];
  return [colIndex * 10, colIndex * 10 + 9];
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generate a valid 3x9 Indian 90-ball Tambola ticket:
 * - 15 numbers total (5 per row)
 * - 1..3 numbers per column, sorted ascending top-to-bottom
 */
export function generateTambolaTicket() {
  const colCounts = new Array(9).fill(1);
  let remaining = 6;
  while (remaining > 0) {
    const candidates = [];
    for (let c = 0; c < 9; c += 1) {
      if (colCounts[c] < 3) candidates.push(c);
    }
    const chosen = candidates[crypto.randomInt(0, candidates.length)];
    colCounts[chosen] += 1;
    remaining -= 1;
  }

  // Sort columns by count descending so max-min row load never exceeds 1.
  const colsByCount = colCounts
    .map((count, col) => ({ col, count }))
    .sort((a, b) => b.count - a.count);

  const rowCounts = [0, 0, 0];
  const colRows = Array.from({ length: 9 }, () => []);

  for (const { col, count } of colsByCount) {
    const rowsOrder = shuffleArray([0, 1, 2]).sort((a, b) => rowCounts[a] - rowCounts[b]);
    const pickedRows = rowsOrder.slice(0, count).sort((a, b) => a - b);
    colRows[col] = pickedRows;
    for (const r of pickedRows) {
      rowCounts[r] += 1;
    }
  }

  const grid = Array.from({ length: 3 }, () => new Array(9).fill(null));
  for (let col = 0; col < 9; col += 1) {
    const [min, max] = getColumnBounds(col);
    const pool = [];
    for (let n = min; n <= max; n += 1) pool.push(n);
    const chosenNumbers = shuffleArray(pool)
      .slice(0, colCounts[col])
      .sort((a, b) => a - b);

    colRows[col].forEach((rowIdx, idx) => {
      grid[rowIdx][col] = chosenNumbers[idx];
    });
  }

  return grid;
}

/**
 * Verify whether a 3x9 grid obeys all 90-ball Tambola ticket rules.
 */
export function isValidTambolaGrid(grid) {
  if (!Array.isArray(grid) || grid.length !== 3) return false;
  const seen = new Set();
  for (let r = 0; r < 3; r += 1) {
    if (!Array.isArray(grid[r]) || grid[r].length !== 9) return false;
    const rowCount = grid[r].filter((v) => v !== null).length;
    if (rowCount !== 5) return false;
  }
  for (let c = 0; c < 9; c += 1) {
    const [min, max] = getColumnBounds(c);
    const colNums = [];
    for (let r = 0; r < 3; r += 1) {
      const val = grid[r][c];
      if (val !== null) {
        if (!Number.isInteger(val) || val < min || val > max || seen.has(val)) return false;
        seen.add(val);
        colNums.push(val);
      }
    }
    if (colNums.length < 1 || colNums.length > 3) return false;
    for (let i = 1; i < colNums.length; i += 1) {
      if (colNums[i] <= colNums[i - 1]) return false;
    }
  }
  return seen.size === 15;
}

/**
 * Validate whether a ticket qualifies for a prize claim given called numbers.
 */
export function validatePrizeClaim(grid, calledNumbers, prizeKey) {
  const calledSet = new Set(calledNumbers);
  const rowNumbers = (rowIdx) => grid[rowIdx].filter((n) => n !== null);
  const allNumbers = grid.flat().filter((n) => n !== null);

  switch (prizeKey) {
    case 'EARLY_FIVE':
      return allNumbers.filter((n) => calledSet.has(n)).length >= 5;
    case 'TOP_LINE':
      return rowNumbers(0).every((n) => calledSet.has(n));
    case 'MIDDLE_LINE':
      return rowNumbers(1).every((n) => calledSet.has(n));
    case 'BOTTOM_LINE':
      return rowNumbers(2).every((n) => calledSet.has(n));
    case 'FULL_HOUSE':
    case 'SECOND_FULL_HOUSE':
      return allNumbers.every((n) => calledSet.has(n));
    case 'FOUR_CORNERS':
    case 'LUCKY_STAR': {
      const top = rowNumbers(0);
      const bottom = rowNumbers(2);
      const corners = [top[0], top.at(-1), bottom[0], bottom.at(-1)];
      if (prizeKey === 'LUCKY_STAR') corners.push(rowNumbers(1)[2]);
      return corners.every((n) => calledSet.has(n));
    }
    default:
      return false;
  }
}

/**
 * Build prize breakdown config for a contest room based on pool size.
 */
export function buildPrizesConfig(ticketPrice, maxTickets, { singlePrizePerPlayer = false } = {}) {
  if (singlePrizePerPlayer) {
    const totalPaise = Math.round(Number(ticketPrice) * Number(maxTickets) * 0.85 * 100);
    // Reserve one paisa for every prize before splitting the rest by share.
    const remainingBudget = Math.max(0, totalPaise - SINGLE_WIN_PRIZES.length);
    let remaining = remainingBudget;
    return SINGLE_WIN_PRIZES.map(({ key, label, share }, index) => {
      const portion = index === SINGLE_WIN_PRIZES.length - 1 ? remaining : Math.floor(remainingBudget * share);
      remaining -= portion;
      return { key, label, payout_per_winner: (portion + 1) / 100, max_winners: 1 };
    });
  }

  const totalPool = Math.round(Number(ticketPrice) * Number(maxTickets) * 0.85);
  return PRIZE_DEFINITIONS.map((def) => {
    const totalForCategory = Math.round(totalPool * def.share);
    const perWinner = Math.max(10, Math.round(totalForCategory / def.defaultMaxWinners));
    return {
      key: def.key,
      label: def.label,
      payout_per_winner: perWinner,
      max_winners: def.defaultMaxWinners,
    };
  });
}

/**
 * Pick the next uncalled random number from 1..90 using crypto.randomInt.
 */
export function pickNextBall(calledNumbers) {
  const calledSet = new Set(calledNumbers);
  const remaining = [];
  for (let n = 1; n <= 90; n += 1) {
    if (!calledSet.has(n)) remaining.push(n);
  }
  if (remaining.length === 0) return null;
  return remaining[crypto.randomInt(0, remaining.length)];
}
