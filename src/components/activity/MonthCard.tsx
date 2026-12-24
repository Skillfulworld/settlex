"use client";

import { useMonthSummary, type MonthKind } from '@/hooks/useMonthSummary';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;

/** Segment colours: the SettleX palette, one per kind. */
const KIND: { key: MonthKind; label: string; color: string }[] = [
  { key: 'swap', label: 'Swaps', color: '#6D5DF6' },
  { key: 'send', label: 'Sends', color: '#F472B6' },
  { key: 'bridge', label: 'Bridges', color: '#16334F' },
  { key: 'checkin', label: 'Check-ins', color: '#B9B0FA' },
  { key: 'task', label: 'Tasks', color: '#FFC2DC' },
];

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 });

function monthName(ym: string | undefined) {
  const d = ym ? new Date(`${ym}-01T00:00:00Z`) : new Date();
  return d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
}

/** A ring that splits the month's transactions by kind. */
function Ring({ counts, total }: { counts: { color: string; n: number }[]; total: number }) {
  const R = 40;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <svg viewBox="0 0 100 100" className="h-[104px] w-[104px] shrink-0 -rotate-90" role="img" aria-label={`${total} transactions this month`}>
      <circle cx="50" cy="50" r={R} fill="none" stroke="#F1F0FF" strokeWidth="13" />
      {total > 0 && counts.filter((c) => c.n > 0).map((c, i) => {
        const len = (c.n / total) * C;
        const el = (
          <circle key={i} cx="50" cy="50" r={R} fill="none" stroke={c.color} strokeWidth="13" strokeLinecap="butt"
            strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} strokeDashoffset={-offset} />
        );
        offset += len;
        return el;
      })}
    </svg>
  );
}

export function MonthCard() {
  const { summary, loading } = useMonthSummary();
  const total = summary?.transactions ?? 0;
  const counts = KIND.map((k) => ({ ...k, n: summary?.byKind[k.key]?.transactions ?? 0 }));
  const used = counts.filter((c) => c.n > 0);

  if (loading && !summary) {
    return <div className="mb-4 h-[156px] animate-pulse rounded-[28px] bg-[#ECEAFB]" aria-hidden />;
  }

  return (
    <section
      aria-label="Your activity this month"
      className="relative mb-4 overflow-hidden rounded-[28px] border border-[#E7E5F6] bg-gradient-to-br from-white via-white to-[#F3F1FF] p-4 shadow-[0_10px_28px_rgba(79,70,229,0.08)]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-[#111827]" style={display}>Your activity</h2>
        <span className="rounded-full bg-[#EDEBFF] px-3 py-1 text-[11px] font-semibold text-[#5B4FE0]">{monthName(summary?.month)}</span>
      </div>

      <div className="mt-3 flex items-center gap-4">
        <div className="relative">
          <Ring counts={counts.map((c) => ({ color: c.color, n: c.n }))} total={total} />
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[26px] font-bold leading-none tabular-nums text-[#111827]" style={display}>{total}</span>
            <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#8A90A8]">{total === 1 ? 'transaction' : 'transactions'}</span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[12px] text-[#5A6178]">Volume this month</p>
          <p className="text-[28px] font-bold leading-tight tabular-nums text-[#111827]" style={display}>{usd(summary?.volumeUsd ?? 0)}</p>
          {used.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              {used.map((c) => (
                <li key={c.key} className="flex items-center gap-1.5 text-[11px] text-[#5A6178]">
                  <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                  {c.label} <span className="font-semibold text-[#111827]">{c.n}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[12px] text-[#5A6178]">No SettleX activity yet this month. Your first swap, send or check-in shows up here.</p>
          )}
        </div>
      </div>
    </section>
  );
}
