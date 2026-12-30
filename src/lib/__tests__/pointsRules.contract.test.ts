// Fails if Penny's points facts ever drift from the Solidity contract.
// Run with: bun test src/lib/__tests__
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POINTS_RULES as R } from '../pointsRules';

const src = readFileSync(new URL('../../../contracts/SettleXPoints.sol', import.meta.url), 'utf8');
const num = (name: string) => {
  const m = src.match(new RegExp(`constant\\s+${name}\\s*=\\s*([0-9_]+)`));
  if (!m) throw new Error(`constant ${name} not found in contract`);
  return Number(m[1].replace(/_/g, ''));
};

test('task rewards and daily limits match the contract', () => {
  assert.deepEqual(R.tasks.swap, { points: num('SWAP_TASK_POINTS'), perDay: num('SWAP_TASK_MAX_CLAIMS') });
  assert.deepEqual(R.tasks.send, { points: num('SEND_TASK_POINTS'), perDay: num('SEND_TASK_MAX_CLAIMS') });
  assert.deepEqual(R.tasks.contact, { points: num('CONTACT_TASK_POINTS'), perDay: num('CONTACT_TASK_MAX_CLAIMS') });
  assert.deepEqual(R.tasks.twitter, { points: num('TWITTER_TASK_POINTS'), perDay: num('TWITTER_TASK_MAX_CLAIMS') });
});

test('referral, grand prize and timing match the contract', () => {
  assert.equal(R.referral.referrerPoints, num('REFERRER_POINTS'));
  assert.equal(R.referral.refereePoints, num('REFEREE_POINTS'));
  assert.equal(R.referral.minReferrerPoints, num('MIN_REFERRER_POINTS'));
  assert.equal(R.grandPrizeDays, num('GRAND_PRIZE_DAY_THRESHOLD'));
  assert.equal(R.grandPrizeBonus, num('GRAND_PRIZE_BONUS'));
  assert.ok(src.includes(`CHECKIN_COOLDOWN = ${R.checkInCooldownHours} hours`));
  assert.ok(src.includes(`STREAK_GRACE_PERIOD = ${R.streakGraceHours} hours`));
});

test('the 7-day reward ladder matches the contract', () => {
  const at = src.indexOf('function _weeklyReward');
  const vals = [...src.slice(at, at + 600).matchAll(/return (\d+);/g)].map((m) => Number(m[1]));
  assert.deepEqual(vals, [...R.weeklyRewards]);
});

test("Penny's fact sheet states every number from the rules", async () => {
  const { SETTLEX_FACTS } = await import('../penny/knowledge');
  const nums = [...R.weeklyRewards, R.grandPrizeBonus, R.grandPrizeDays, R.tasks.contact.points, R.tasks.swap.points, R.tasks.send.points, R.tasks.twitter.points, R.referral.referrerPoints, R.referral.refereePoints, R.referral.minReferrerPoints];
  for (const n of nums) assert.ok(SETTLEX_FACTS.includes(String(n)), `fact sheet is missing ${n}`);
  assert.ok(SETTLEX_FACTS.includes('00:00 UTC'));
  assert.ok(!SETTLEX_FACTS.includes('undefined'));
  assert.ok(!SETTLEX_FACTS.includes('${'));
});
