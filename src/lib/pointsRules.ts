/**
 * The points rules as the deployed SettleXPoints contract enforces them.
 * Penny's fact sheet is built from these numbers. A test compares them with the
 * Solidity source so they can never silently drift apart.
 */
export const POINTS_RULES = {
  weeklyRewards: [5, 6, 7, 8, 9, 10, 15],
  checkInCooldownHours: 20,
  streakGraceHours: 48,
  grandPrizeDays: 30,
  grandPrizeBonus: 45,
  checkInFeeUsdc: '0.01',
  tasks: {
    contact: { points: 5, perDay: 1 },
    swap: { points: 10, perDay: 3 },
    send: { points: 8, perDay: 2 },
    twitter: { points: 15, perDay: 1 },
  },
  referral: { referrerPoints: 10, refereePoints: 5, minReferrerPoints: 20 },
} as const;
