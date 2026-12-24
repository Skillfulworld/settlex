"use client";

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { ACTIVITY_EVENT } from '@/lib/taskProgress';

export type MonthKind = 'send' | 'swap' | 'bridge' | 'checkin' | 'task';
export interface MonthSummary {
  month: string;
  transactions: number;
  volumeUsd: number;
  byKind: Record<MonthKind, { transactions: number; volumeUsd: number }>;
}

/** This month's verified SettleX activity for the signed-in wallet. */
export function useMonthSummary() {
  const { sessionToken } = useAuth();
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!sessionToken) { setLoading(false); return; }
    try {
      const res = await fetch('/api/activity/summary', { headers: { Authorization: `Bearer ${sessionToken}` }, cache: 'no-store' });
      if (res.ok) setSummary((await res.json()) as MonthSummary);
    } catch { /* keep what we had */ }
    setLoading(false);
  }, [sessionToken]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const on = () => { window.setTimeout(() => void load(), 1500); };
    window.addEventListener(ACTIVITY_EVENT, on);
    return () => window.removeEventListener(ACTIVITY_EVENT, on);
  }, [load]);

  return { summary, loading, refresh: load };
}
