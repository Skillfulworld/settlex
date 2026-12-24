"use client";

import { useState, useEffect, useCallback } from 'react';
import { MessageCircle, Repeat2, RefreshCw, ArrowUpRight, Users } from 'lucide-react';
import PageLayout from '@/components/PageLayout';
import { usePoints } from '@/hooks/usePoints';
import { useTaskStatus, taskProgress } from '@/hooks/useTaskStatus';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { TaskCard } from '@/components/points/TaskCard';
import { PointsHero, WeeklyCheckIn, GrandPrize, ReferralCard, HistoryCard } from '@/components/points/ProgressCards';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;
const TWEET_URL = 'https://x.com/Settle_xchange/status/2108646781496271089';

export default function PointsPage() {
  const {
    total, streak, weeklyDays, isCheckInAvailable, cycleDay, todayPoints,
    completedWeeklyDays, grandPrizeProgress, checkInStatus, doCheckIn, isLoading,
    doClaimContactTask, doClaimServerTask, doClaimTwitterTask, doClaimReferral,
    taskStatus, taskError, hasBeenReferred, referralCount,
  } = usePoints();
  const { walletAddress, isConnected, connectWallet } = useWallet();
  const { sessionToken, signIn, isSigningIn } = useAuth();
  const tasks = useTaskStatus();

  // ── X task (manual review): visited / submitted, per wallet and day ──────────
  const todayKey = new Date().toISOString().slice(0, 10);
  const xKey = `settlex_x_${(walletAddress ?? 'anon').toLowerCase()}_${todayKey}`;
  const [xState, setXState] = useState<{ visited?: boolean; pending?: boolean }>({});
  useEffect(() => {
    try { setXState(JSON.parse(localStorage.getItem(xKey) || '{}')); } catch { setXState({}); }
  }, [xKey]);
  const saveX = (next: { visited?: boolean; pending?: boolean }) => {
    setXState(next);
    try { localStorage.setItem(xKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  // ── Referral: claim automatically the first time a referred wallet connects ─
  const autoClaim = useCallback(async () => {
    if (!isConnected || !walletAddress || hasBeenReferred) return;
    try {
      const referrer = localStorage.getItem('settlex_referrer');
      if (referrer && referrer.toLowerCase() !== walletAddress.toLowerCase()) {
        await doClaimReferral(referrer);
        localStorage.removeItem('settlex_referrer');
      }
    } catch { /* silent */ }
  }, [isConnected, walletAddress, hasBeenReferred, doClaimReferral]);
  useEffect(() => { void autoClaim(); }, [autoClaim]);

  const referralLink = walletAddress ? `https://www.settlex.click/r/${walletAddress.toLowerCase()}` : '';

  // ── Task cards ──────────────────────────────────────────────────────────────
  const busy = (id: string) => taskStatus[id] === 'loading';
  const err = (id: string) => (taskStatus[id] === 'error' ? taskError[id] : undefined);
  const contact = taskProgress('TASK_CONTACT', tasks.status, tasks.contactSaved);
  const swap = taskProgress('TASK_SWAP', tasks.status, false);
  const send = taskProgress('TASK_SEND', tasks.status, false);
  const waiting = tasks.loading && !tasks.status;

  const claim = async (id: 'TASK_CONTACT' | 'TASK_SWAP' | 'TASK_SEND') => {
    if (id === 'TASK_CONTACT') await doClaimContactTask(); else await doClaimServerTask(id);
    void tasks.refresh(false);
  };
  const ago = tasks.updatedAt ? Math.max(0, Math.round((Date.now() - tasks.updatedAt) / 1000)) : null;

  const taskList = (
    <section aria-label="Tasks" className="space-y-3">
      <div className="flex items-end justify-between gap-3 px-1">
        <div>
          <h2 className="text-[18px] font-semibold text-[#111827]" style={display}>Earn more points</h2>
          <p className="text-[12px] text-[#5A6178]">Tasks finish by themselves. Claim when they're ready.</p>
        </div>
        <button
          type="button"
          onClick={() => void tasks.refresh(true)}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#E7E5F6] bg-white px-3 text-[12px] font-semibold text-[#4F46E5] hover:bg-[#F3F2FF]"
          aria-label="Check my activity again"
        >
          <RefreshCw size={13} aria-hidden /> Refresh
        </button>
      </div>

      {isConnected && !sessionToken && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#92400E]">
          <span>Sign in with your wallet to track your tasks.</span>
          <button type="button" onClick={() => void signIn()} disabled={isSigningIn} className="shrink-0 rounded-full bg-[#6D5DF6] px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-60">
            {isSigningIn ? 'Signing in...' : 'Sign in'}
          </button>
        </div>
      )}
      {tasks.failed && !tasks.status && (
        <p className="rounded-2xl bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]" role="alert">We couldn't check your activity just now. Tap Refresh to try again.</p>
      )}

      <TaskCard
        icon={MessageCircle} title="Engage on X" description="Reply to and repost the latest Settle Exchange tweet." points={15} perDay="1 per day"
        connected={isConnected} busy={busy('TASK_TWITTER')} error={err('TASK_TWITTER')}
        manual={{ visited: !!xState.visited, pending: !!xState.pending, url: TWEET_URL, viewLabel: 'View tweet', onVisit: () => saveX({ ...xState, visited: true }) }}
        onClaim={async () => { await doClaimTwitterTask(); saveX({ visited: true, pending: true }); }}
      />
      <TaskCard
        icon={Users} title="Add a contact" description="Save a new contact with a wallet address." points={5} perDay="1 per day" unit="contact"
        connected={isConnected} busy={busy('TASK_CONTACT')} error={err('TASK_CONTACT')} progress={contact} loading={waiting}
        href="/contacts/add" hrefLabel="Add contact" onClaim={() => void claim('TASK_CONTACT')}
      />
      <TaskCard
        icon={Repeat2} title="Swap assets" description="Swap any supported tokens on Arc Mainnet. Each swap earns a claim." points={10} perDay="3 per day" unit="swaps"
        connected={isConnected} busy={busy('TASK_SWAP')} error={err('TASK_SWAP')} progress={swap} loading={waiting}
        href="/swap" hrefLabel="Swap now" onClaim={() => void claim('TASK_SWAP')}
      />
      <TaskCard
        icon={ArrowUpRight} title="Send USDC" description="Send USDC to a contact or any wallet on Arc Mainnet. Each send earns a claim." points={8} perDay="2 per day" unit="sends"
        connected={isConnected} busy={busy('TASK_SEND')} error={err('TASK_SEND')} progress={send} loading={waiting}
        href="/send" hrefLabel="Send now" onClaim={() => void claim('TASK_SEND')}
      />
      {ago !== null && <p className="px-1 text-[11px] text-[#8A90A8]">Checked {ago < 5 ? 'just now' : `${ago}s ago`}</p>}
    </section>
  );

  const connectPrompt = !isConnected && (
    <div className="flex items-center justify-between gap-3 rounded-[28px] border border-[#E7E5F6] bg-white p-4 shadow-[0_6px_18px_rgba(79,70,229,0.06)]">
      <p className="text-[14px] text-[#5A6178]">Connect your wallet to see your points and claim tasks.</p>
      <button type="button" onClick={() => void connectWallet()} className="shrink-0 rounded-full bg-[#6D5DF6] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#5B4DE0]">Connect wallet</button>
    </div>
  );

  return (
    <PageLayout fullWidth>
      <div className="w-full bg-[#F6F5FF] lg:grid lg:h-[calc(100dvh-65px)] lg:grid-cols-2">
        {/* Left: your progress (on phones the tasks follow the check-in) */}
        <div className="space-y-4 px-4 pb-28 pt-5 lg:overflow-y-auto lg:border-r lg:border-[#E7E5F6] lg:px-6 lg:pb-8">
          {connectPrompt}
          <PointsHero total={total} streak={streak} todayPoints={todayPoints} canCheckIn={isCheckInAvailable} loading={isLoading && total === 0} />
          <WeeklyCheckIn
            weeklyDays={weeklyDays} cycleDay={cycleDay} canCheckIn={isCheckInAvailable} completed={completedWeeklyDays}
            todayPoints={todayPoints} status={checkInStatus} loading={isLoading} onCheckIn={() => void doCheckIn()}
          />
          <div className="lg:hidden">{taskList}</div>
          <GrandPrize progress={grandPrizeProgress} />
          <ReferralCard link={referralLink} count={referralCount} />
          <HistoryCard />
        </div>

        {/* Right (desktop): tasks */}
        <div className="hidden space-y-4 px-6 pb-8 pt-5 lg:block lg:overflow-y-auto">
          {taskList}
        </div>
      </div>
    </PageLayout>
  );
}
