"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sparkles, X } from 'lucide-react';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { ACTIVITY_EVENT, CONTACT_SAVED_EVENT, fetchTaskStatus, type TaskId } from '@/lib/taskProgress';

/**
 * Shows "Points are available to claim" the moment a daily task completes by itself:
 * a first new contact of the day, or a swap / USDC send the server just verified.
 * Renders nothing else; it listens for events.
 */
export function TaskNotifier() {
  const { walletAddress } = useWallet();
  const { sessionToken } = useAuth();
  const pathname = usePathname();
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!walletAddress || !sessionToken) return;
    const show = (id: string) => {
      if (seen.current.has(id)) return;
      seen.current.add(id);
      setShown(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setShown(false), 9000);
    };
    const onActivity = async (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind;
      if (kind !== 'swap' && kind !== 'send') return;
      const task: TaskId = kind === 'swap' ? 'TASK_SWAP' : 'TASK_SEND';
      const s = await fetchTaskStatus(sessionToken);
      const n = s?.ready[task as 'TASK_SWAP' | 'TASK_SEND'] ?? 0;
      if (s && n > 0) show(`${task}:${s.claims[task] + n}`);          // a new claim was just earned
    };
    const onContact = async () => {
      const s = await fetchTaskStatus(sessionToken);
      if (s && s.claims.TASK_CONTACT < s.limits.TASK_CONTACT) show(`TASK_CONTACT:${s.day}`);
    };
    window.addEventListener(ACTIVITY_EVENT, onActivity);
    window.addEventListener(CONTACT_SAVED_EVENT, onContact);
    return () => {
      window.removeEventListener(ACTIVITY_EVENT, onActivity);
      window.removeEventListener(CONTACT_SAVED_EVENT, onContact);
    };
  }, [walletAddress, sessionToken]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!shown || pathname?.startsWith('/points')) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="task-banner"
      className="fixed inset-x-3 top-3 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-[#E7E5F6] bg-white py-2.5 pl-3 pr-2 shadow-[0_12px_32px_rgba(79,70,229,0.18)] min-[900px]:inset-x-auto min-[900px]:right-5 min-[900px]:top-[76px] min-[900px]:mx-0"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFE3EE] text-[#B4236B]"><Sparkles size={18} aria-hidden /></span>
      <p className="flex-1 text-[13px] font-medium leading-snug text-[#111827]">Points are available to claim on the Points page</p>
      <Link href="/points" onClick={() => setShown(false)} className="shrink-0 rounded-full bg-[#6D5DF6] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#5B4DE0]">
        Claim
      </Link>
      <button type="button" aria-label="Dismiss" onClick={() => setShown(false)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8A90A8] hover:bg-[#F3F2FF]">
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
