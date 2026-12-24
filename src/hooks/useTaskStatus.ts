"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useWallet } from '@/context/WalletContext';
import {
  ACTIVITY_EVENT, CONTACT_SAVED_EVENT, contactSavedToday, fetchTaskStatus, type TaskStatus,
} from '@/lib/taskProgress';

/**
 * Today's task progress for the connected wallet: verified swaps/sends from the ledger and the
 * claims already made on-chain. Refreshes on its own (every 15s while visible, and right after an
 * action is recorded) so tasks complete without the user doing anything.
 */
export function useTaskStatus() {
  const { sessionToken } = useAuth();
  const { walletAddress } = useWallet();
  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [contactSaved, setContactSaved] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async (discover = false) => {
    if (!sessionToken || !walletAddress) { setLoading(false); return; }
    const s = await fetchTaskStatus(sessionToken, discover);
    if (!alive.current) return;
    if (s) { setStatus(s); setFailed(false); setUpdatedAt(Date.now()); } else { setFailed(true); }
    setLoading(false);
  }, [sessionToken, walletAddress]);

  // First look: also ask the server to find anything the browser never reported
  useEffect(() => { alive.current = true; void load(true); return () => { alive.current = false; }; }, [load]);

  useEffect(() => { setContactSaved(contactSavedToday(walletAddress)); }, [walletAddress]);

  useEffect(() => {
    const tick = () => { if (!document.hidden) void load(false); };
    const iv = setInterval(tick, 15_000);
    const onActivity = () => setTimeout(() => void load(false), 600);
    const onContact = () => { setContactSaved(contactSavedToday(walletAddress)); void load(false); };
    const onVis = () => { if (!document.hidden) void load(false); };
    window.addEventListener(ACTIVITY_EVENT, onActivity);
    window.addEventListener(CONTACT_SAVED_EVENT, onContact);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(iv);
      window.removeEventListener(ACTIVITY_EVENT, onActivity);
      window.removeEventListener(CONTACT_SAVED_EVENT, onContact);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load, walletAddress]);

  return { status, loading, failed, updatedAt, contactSaved, refresh: load };
}

/** How one task looks right now. */
export interface TaskProgress {
  limit: number;      // claims allowed per day
  earned: number;     // claims earned so far today (capped at the limit)
  claimed: number;    // claims already made on-chain today
  ready: number;      // earned but not yet claimed
  done: boolean;      // nothing left to do today
}

export function taskProgress(id: 'TASK_CONTACT' | 'TASK_SWAP' | 'TASK_SEND', status: TaskStatus | null, contactSaved: boolean): TaskProgress {
  const limit = status?.limits[id] ?? (id === 'TASK_SWAP' ? 3 : id === 'TASK_SEND' ? 2 : 1);
  const claimed = status?.claims[id] ?? 0;
  const raw = id === 'TASK_SWAP' ? status?.swaps ?? 0 : id === 'TASK_SEND' ? status?.sends ?? 0 : (contactSaved || claimed > 0 ? 1 : 0);
  const earned = Math.min(Math.max(raw, claimed), limit);
  return { limit, earned, claimed, ready: Math.max(0, earned - claimed), done: claimed >= limit };
}
