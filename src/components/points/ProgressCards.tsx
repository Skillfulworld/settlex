"use client";

import { useState } from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, Copy, Flame, History, Link2, Loader2, Trophy, Users, RefreshCw } from 'lucide-react';
import { WEEKLY_REWARDS, GRAND_PRIZE_30, GRAND_PRIZE_STREAK } from '@/hooks/usePoints';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;
const card = 'rounded-[28px] border border-[#E7E5F6] bg-white p-5 shadow-[0_8px_24px_rgba(79,70,229,0.07)]';

/** Total points and streak, on the same navy-to-violet as the rest of the app, with the SettleX shapes. */
export function PointsHero({ total, streak, todayPoints, canCheckIn, loading, onRefresh, refreshing = false, historyHref }: {
  total: number; streak: number; todayPoints: number; canCheckIn: boolean; loading: boolean;
  onRefresh?: () => void; refreshing?: boolean; historyHref?: string;
}) {
  return (
    <section className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-[#16334F] via-[#26357F] to-[#5B4DE0] p-6 text-white shadow-[0_16px_40px_rgba(38,53,127,0.35)]" aria-label="Your points">
      <span aria-hidden className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-[#FF8FB8]/35" />
      <span aria-hidden className="pointer-events-none absolute right-10 top-24 h-10 w-10 rotate-12 rounded-xl bg-[#FFD66B]/35" />
      <span aria-hidden className="pointer-events-none absolute -bottom-5 right-24 h-16 w-16 rounded-full border-[6px] border-[#7EE2C0]/35" />
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={refreshing ? 'Refreshing your points' : 'Refresh your points'}
          title="Refresh"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-70"
        >
          <RefreshCw size={18} aria-hidden className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
        </button>
      )}
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">Your points</p>
      <p className="mt-1 flex items-end gap-2 tabular-nums" style={display}>
        <span className="text-[54px] font-bold leading-none tracking-[-0.03em]" data-testid="total-points">
          {loading ? '...' : total.toLocaleString()}
        </span>
        <span className="mb-1.5 text-[16px] font-semibold text-white/75">pts</span>
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[12px] font-semibold backdrop-blur">
          <Flame size={14} className="text-[#FFB5D3]" aria-hidden /> {streak}-day streak
        </span>
        <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[12px] font-semibold backdrop-blur">
          {canCheckIn ? <>Check in for <span className="tabular-nums">+{todayPoints}</span> pts</> : <><CheckCircle2 size={14} className="text-[#7EE2C0]" aria-hidden /> Checked in today</>}
        </span>
        {historyHref && (
          <Link href={historyHref} className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-bold text-[#26357F] shadow-sm transition hover:bg-[#FFE3EE] hover:text-[#B4236B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
            <History size={14} aria-hidden /> Points history
          </Link>
        )}
      </div>
    </section>
  );
}

export function WeeklyCheckIn({ weeklyDays, cycleDay, canCheckIn, completed, todayPoints, status, loading, onCheckIn }: {
  weeklyDays: boolean[]; cycleDay: number; canCheckIn: boolean; completed: number; todayPoints: number;
  status: string; loading: boolean; onCheckIn: () => void;
}) {
  const working = status === 'approving' || status === 'confirming' || status === 'loading';
  return (
    <section className={card} aria-label="Daily check-in">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[#111827]" style={display}>Daily check-in</h2>
          <p className="mt-0.5 text-[13px] text-[#5A6178]">{completed} of 7 days this week</p>
        </div>
        {canCheckIn
          ? <span className="rounded-full bg-[#FFE3EE] px-3 py-1 text-[11px] font-bold text-[#B4236B]">Available</span>
          : <span className="rounded-full bg-[#DCFCE7] px-3 py-1 text-[11px] font-bold text-[#15803D]">Done today</span>}
      </div>

      <ol className="mb-4 grid grid-cols-7 gap-1.5">
        {WEEKLY_REWARDS.map((pts, i) => {
          const done = weeklyDays[i];
          const today = !done && i === cycleDay && canCheckIn;
          return (
            <li
              key={i}
              aria-label={`Day ${i + 1}: ${done ? 'done' : today ? 'today' : 'upcoming'}, ${pts} points`}
              className={`flex flex-col items-center gap-0.5 rounded-2xl border py-2 ${
                done ? 'border-[#6D5DF6] bg-[#6D5DF6] text-white'
                : today ? 'border-[#F472B6] bg-[#FFE3EE] text-[#B4236B]'
                : 'border-[#E7E5F6] bg-[#F6F5FF] text-[#8A90A8]'
              }`}
            >
              <span className="text-[9px] font-semibold uppercase opacity-80">Day {i + 1}</span>
              {done ? <Check size={14} aria-hidden /> : i === 6 ? <Trophy size={14} aria-hidden /> : <span className="text-[11px] font-bold tabular-nums">+{pts}</span>}
            </li>
          );
        })}
      </ol>

      {canCheckIn ? (
        <button
          type="button"
          onClick={onCheckIn}
          disabled={working || loading}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#6D5DF6] text-[15px] font-semibold text-white shadow-[0_8px_22px_rgba(109,93,246,0.32)] transition-all hover:bg-[#5B4DE0] active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
        >
          {working && <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {status === 'approving' ? 'Approving USDC...' : status === 'confirming' ? 'Confirm in your wallet...' : working ? 'Checking in...' : `Check in for +${todayPoints} pts`}
        </button>
      ) : (
        <div className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#F3F2FF] text-[14px] font-semibold text-[#5A6178]">
          <CheckCircle2 size={16} className="text-[#6D5DF6]" aria-hidden /> Checked in. Come back tomorrow.
        </div>
      )}
      <p className="mt-2 text-center text-[11px] text-[#8A90A8]">A check-in costs a 0.01 USDC fee plus a small network fee.</p>
    </section>
  );
}

export function GrandPrize({ progress }: { progress: number }) {
  const pct = Math.min(100, Math.round((progress / GRAND_PRIZE_STREAK) * 100));
  return (
    <section className={card} aria-label="30-day grand prize">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFE3EE] text-[#B4236B]"><Trophy size={22} aria-hidden /></span>
          <div>
            <h2 className="text-[16px] font-semibold text-[#111827]" style={display}>30-day grand prize</h2>
            <p className="text-[12px] text-[#5A6178]">Check in 30 days in a row</p>
          </div>
        </div>
        <span className="rounded-full bg-[#FFE3EE] px-3 py-1 text-[13px] font-bold tabular-nums text-[#B4236B]">+{GRAND_PRIZE_30} pts</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F3F2FF]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={GRAND_PRIZE_STREAK}>
        <div className="h-full rounded-full bg-gradient-to-r from-[#6D5DF6] to-[#F472B6] transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[12px] text-[#5A6178]">
        {progress} of {GRAND_PRIZE_STREAK} days{progress >= GRAND_PRIZE_STREAK ? '. Unlocked!' : `. ${GRAND_PRIZE_STREAK - progress} more to go.`}
      </p>
    </section>
  );
}

export function ReferralCard({ link, count }: { link: string; count: number }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (!link) return;
    navigator.clipboard.writeText(link).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className={card} aria-label="Refer a friend">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4F46E5]"><Users size={22} aria-hidden /></span>
          <h2 className="text-[16px] font-semibold text-[#111827]" style={display}>Refer a friend</h2>
        </div>
        <span className="rounded-full bg-[#FFE3EE] px-3 py-1 text-[13px] font-bold text-[#B4236B]">+10 pts</span>
      </div>
      <p className="mb-3 text-[13px] leading-snug text-[#5A6178]">
        Share your link. When a friend joins and checks in, you earn 10 pts and they earn 5.
        {count > 0 && <span className="ml-1 font-semibold text-[#4F46E5]">{count} referral{count !== 1 ? 's' : ''} so far.</span>}
      </p>
      {link ? (
        <div className="flex items-center gap-2 rounded-2xl border border-[#E7E5F6] bg-[#F6F5FF] p-1.5 pl-3">
          <Link2 size={15} className="shrink-0 text-[#8A90A8]" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#374151]">{link}</span>
          <button type="button" onClick={copy} className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#6D5DF6] px-3.5 text-[13px] font-semibold text-white hover:bg-[#5B4DE0]">
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}{copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      ) : (
        <p className="text-[13px] text-[#8A90A8]">Connect your wallet to get your referral link.</p>
      )}
    </section>
  );
}

export function HistoryCard() {
  return (
    <Link href="/points/history" className="flex items-center gap-3 rounded-[28px] border border-[#E7E5F6] bg-white p-4 shadow-[0_6px_18px_rgba(79,70,229,0.06)] transition-colors hover:bg-[#F6F5FF]">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4F46E5]"><History size={22} aria-hidden /></span>
      <span className="flex-1">
        <span className="block text-[15px] font-semibold text-[#111827]" style={display}>Points history</span>
        <span className="block text-[12px] text-[#5A6178]">See every check-in, task and bonus you earned, and how.</span>
      </span>
    </Link>
  );
}
