const SHOWCASE_WINNERS = [
  { id: 'demo-1', winner_name: 'Rohan Kulkarni', prize_label: '1st Full House', payout_amount: 15000, is_showcase: true },
  { id: 'demo-2', winner_name: 'Priya Menon', prize_label: 'Top Line', payout_amount: 5250, is_showcase: true },
  { id: 'demo-3', winner_name: 'Vikram Patel', prize_label: 'Early Five', payout_amount: 3750, is_showcase: true },
  { id: 'demo-4', winner_name: 'Ananya Desai', prize_label: '2nd Full House', payout_amount: 9000, is_showcase: true },
  { id: 'demo-5', winner_name: 'Kabir Verma', prize_label: 'Four Corners', payout_amount: 4500, is_showcase: true },
  { id: 'demo-6', winner_name: 'Sneha Joshi', prize_label: 'Middle Line', payout_amount: 5250, is_showcase: true },
  { id: 'demo-7', winner_name: 'Arjun Nair', prize_label: 'Lucky Star', payout_amount: 4500, is_showcase: true },
  { id: 'demo-8', winner_name: 'Meera Gupta', prize_label: 'Bottom Line', payout_amount: 5250, is_showcase: true },
];

/**
 * Format a full player name compactly for public winner ticker display (e.g. "Aarav S.").
 */
export function formatWinnerDisplayName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Player';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Combine live verified database winners with fallback entries when fewer than 6 claims exist.
 */
export function buildWinnerTickerItems(liveWinners = []) {
  const validLive = (Array.isArray(liveWinners) ? liveWinners : [])
    .filter((w) => w && Number(w.payout_amount) > 0)
    .map((w) => ({
      id: `live-${w.id}`,
      winner_name: formatWinnerDisplayName(w.winner_name),
      prize_label: w.prize_label || 'Prize Win',
      payout_amount: Number(w.payout_amount),
      is_showcase: false,
    }));

  if (validLive.length >= 6) return validLive;

  const needed = 8 - validLive.length;
  const fallback = SHOWCASE_WINNERS.slice(0, needed).map((w) => ({
    ...w,
    winner_name: formatWinnerDisplayName(w.winner_name),
  }));
  return [...validLive, ...fallback];
}
