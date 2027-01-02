'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, ExternalLink, Gift, Loader2, RefreshCw, Users, Zap } from 'lucide-react';
import { useWallet } from '@/context/WalletContext';
import { getSessionToken, POINTS_CHANGED_EVENT } from '@/lib/taskProgress';
import type { PointsHistory, PointsEntry } from '@/lib/pointsHistory';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;
const card = 'rounded-[28px] border border-[#E7E5F6] bg-white shadow-[0_6px_18px_rgba(79,70,229,0.06)]';
type Filter = 'all' | 'checkin' | 'task' | 'referral';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'checkin', label: 'Check-ins' }, { key: 'task', label: 'Tasks' }, { key: 'referral', label: 'Bonuses' },
];
const EXPLORER = 'https://explorer.arc.io/tx/';

function dayLabel(ms: number): string {
  const d = new Date(ms); const now = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (same(d, now)) return 'Today';
  if (same(d, y)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
const timeLabel = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function Icon({ kind }: { kind: PointsEntry['kind'] }) {
  if (kind === 'checkin') return <Zap size={20} aria-hidden />;
  if (kind === 'referral') return <Users size={20} aria-hidden />;
  return <CheckCircle2 size={20} aria-hidden />;
}

export default function PointsHistoryPage() {
  const { isConnected, walletAddress } = useWallet();
  const [data, setData] = useState<PointsHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const retries = useRef(0);

  const load = useCallback(async (force = false) => {
    const token = getSessionToken();
    if (!walletAddress || !token) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/points/history${force ? '?force=1' : ''}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'We could not load your history right now.');
      setData(j as PointsHistory);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not load your history right now.');
    } finally { setLoading(false); }
  }, [walletAddress]);

  useEffect(() => { retries.current = 0; void load(); }, [load]);
  useEffect(() => {
    const onChanged = () => { retries.current = 0; void load(true); };
    window.addEventListener(POINTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(POINTS_CHANGED_EVENT, onChanged);
  }, [load]);

  // Older entries are read a few at a time, so keep asking until they are all in.
  useEffect(() => {
    if (!data || data.incomplete === 0 || loading || retries.current >= 8) return;
    const t = setTimeout(() => { retries.current += 1; void load(true); }, 2500);
    return () => clearTimeout(t);
  }, [data, loading, load]);

  const shown = useMemo(() => (data?.entries ?? []).filter((e) => filter === 'all' || e.kind === filter), [data, filter]);
  const groups = useMemo(() => {
    const out: { label: string; items: PointsEntry[] }[] = [];
    for (const e of shown) {
      const label = dayLabel(e.time);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(e); else out.push({ label, items: [e] });
    }
    return out;
  }, [shown]);

  const collecting = !!data && data.incomplete > 0;
  const total = data?.total ?? 0;
  const parts = data ? [
    { label: 'Check-ins', value: data.entries.filter((e) => e.kind === 'checkin').reduce((s, e) => s + e.points, 0), color: '#6D5DF6' },
    { label: 'Tasks', value: data.entries.filter((e) => e.kind === 'task').reduce((s, e) => s + e.points, 0), color: '#F472B6' },
    { label: 'Bonuses', value: data.entries.filter((e) => e.kind === 'referral').reduce((s, e) => s + e.points, 0) + (collecting ? 0 : data.other), color: '#16334F' },
  ] : [];

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-32 pt-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href="/points" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#5A6178] hover:text-[#111827]"><ArrowLeft size={18} aria-hidden /> Points</Link>
        <button type="button" onClick={() => { retries.current = 0; void load(true); }} disabled={loading} aria-label="Refresh history"
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E7E5F6] bg-white px-4 text-[13px] font-semibold text-[#111827] hover:bg-[#F6F5FF] disabled:opacity-60">
          <RefreshCw size={16} aria-hidden className={loading ? 'animate-spin motion-reduce:animate-none' : ''} /> Refresh
        </button>
      </div>
      <h1 className="text-[28px] font-bold leading-tight text-[#111827]" style={display}>Points history</h1>
      <p className="mt-1 text-[14px] text-[#5A6178]">Every way your points were earned, read straight from the blockchain.</p>

      {!isConnected && <div className={`${card} mt-5 p-5 text-[14px] text-[#5A6178]`}>Connect your wallet to see your points history.</div>}
      {isConnected && !getSessionToken() && !data && !loading && <div className={`${card} mt-5 p-5 text-[14px] text-[#5A6178]`}>Sign in with your wallet to see your points history.</div>}
      {error && <div role="alert" className="mt-5 rounded-2xl bg-[#FDECEC] p-4 text-[14px] text-[#6B1F1F]">{error}</div>}

      {isConnected && (data || loading) && !error && (
        <>
          <section className={`${card} mt-5 p-5`} aria-label="Points summary">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5A6178]">Total points</p>
                <p className="text-[40px] font-bold leading-none tabular-nums text-[#111827]" style={display}>{data ? total.toLocaleString() : '...'}</p>
              </div>
              {collecting && <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFE3EE] px-3 py-1.5 text-[12px] font-semibold text-[#B4236B]"><Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> Collecting older entries</span>}
            </div>
            {data && total > 0 && (
              <>
                <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-[#F3F2FF]" aria-hidden>
                  {parts.map((p) => p.value > 0 && <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
                </div>
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#5A6178]">
                  {parts.map((p) => <li key={p.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden /> {p.label} <b className="tabular-nums text-[#111827]">{p.value}</b></li>)}
                </ul>
              </>
            )}
          </section>

          <div className="mt-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter history">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}
                className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors ${filter === f.key ? 'bg-[#FFE3EE] text-[#B4236B]' : 'border border-[#E7E5F6] bg-white text-[#5A6178] hover:bg-[#F6F5FF]'}`}>{f.label}</button>
            ))}
          </div>

          {data && data.entries.length === 0 && !collecting && (
            <div className={`${card} mt-4 p-6 text-center`}>
              <p className="text-[15px] font-semibold text-[#111827]" style={display}>No points earned yet</p>
              <p className="mt-1 text-[13px] text-[#5A6178]">Check in today or complete a daily task to earn your first points.</p>
              <Link href="/points" className="mt-4 inline-flex h-11 items-center rounded-full bg-[#6D5DF6] px-6 text-[14px] font-semibold text-white">Go to Points</Link>
            </div>
          )}

          {groups.map((g) => (
            <section key={g.label} className="mt-5" aria-label={g.label}>
              <h2 className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5A6178]">{g.label}</h2>
              <ul className={`${card} divide-y divide-[#F0EEFB] overflow-hidden`}>
                {g.items.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-3.5">
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${e.kind === 'checkin' ? 'bg-[#EEF0FF] text-[#4F46E5]' : e.kind === 'task' ? 'bg-[#FFE3EE] text-[#B4236B]' : 'bg-[#E6F7F0] text-[#0F7B55]'}`}><Icon kind={e.kind} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-[#111827]">{e.title}</span>
                      <span className="block text-[12.5px] leading-snug text-[#5A6178]">{e.detail} · {timeLabel(e.time)}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-[#FFE3EE] px-3 py-1 text-[13px] font-bold tabular-nums text-[#B4236B]">+{e.points}</span>
                    <a href={`${EXPLORER}${e.txHash}`} target="_blank" rel="noopener noreferrer" aria-label="View this transaction on the explorer" className="shrink-0 text-[#8A90A8] hover:text-[#111827]"><ExternalLink size={16} aria-hidden /></a>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {data && !collecting && data.other > 0 && (filter === 'all' || filter === 'referral') && (
            <div className={`${card} mt-5 flex items-start gap-3 p-4`}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E6F7F0] text-[#0F7B55]"><Gift size={20} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-[#111827]">Other rewards</span>
                <span className="block text-[12.5px] leading-snug text-[#5A6178]">Points that arrive without a transaction from you, such as the X task (approved by the team) or a friend joining with your link.</span>
              </span>
              <span className="shrink-0 rounded-full bg-[#FFE3EE] px-3 py-1 text-[13px] font-bold tabular-nums text-[#B4236B]">+{data.other}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
