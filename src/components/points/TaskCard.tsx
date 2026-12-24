"use client";

import Link from 'next/link';
import { CheckCircle2, ExternalLink, Loader2, Sparkles, type LucideIcon } from 'lucide-react';
import type { TaskProgress } from '@/hooks/useTaskStatus';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;

interface Props {
  icon: LucideIcon;
  title: string;
  description: string;
  points: number;
  perDay: string;                 // e.g. "3 per day"
  connected: boolean;
  busy: boolean;
  error?: string;
  /** Automatic tasks: progress comes from verified activity. */
  progress?: TaskProgress | null;
  loading?: boolean;
  unit?: string;                  // "swaps", "sends", "contact"
  href?: string;
  hrefLabel?: string;
  onClaim?: () => void;
  /** Manual-review task (X): view first, then submit. */
  manual?: { visited: boolean; pending: boolean; onVisit: () => void; url: string; viewLabel: string };
}

/** One dot per daily claim: claimed (violet), earned and waiting (pink), still to do (empty). */
function Dots({ progress }: { progress: TaskProgress }) {
  return (
    <div className="flex items-center gap-1.5" role="img" aria-label={`${progress.claimed} claimed, ${progress.ready} ready, ${progress.limit} per day`}>
      {Array.from({ length: progress.limit }, (_, i) => {
        const claimed = i < progress.claimed;
        const ready = !claimed && i < progress.claimed + progress.ready;
        return (
          <span
            key={i}
            className={`h-2.5 w-2.5 rounded-full border transition-colors ${
              claimed ? 'border-[#6D5DF6] bg-[#6D5DF6]'
              : ready ? 'border-[#F472B6] bg-[#F9A8D4]'
              : 'border-[#D9D6F3] bg-white'
            }`}
          />
        );
      })}
    </div>
  );
}

export function TaskCard(p: Props) {
  const Icon = p.icon;
  const pr = p.progress ?? null;
  const ready = !!pr && pr.ready > 0;
  const done = !!pr && pr.done;
  const manualPending = !!p.manual?.pending;

  const sub = pr
    ? done ? 'All done for today. Back tomorrow.'
      : ready ? `${pr.ready} ready to claim`
      : `${pr.earned} of ${pr.limit} ${p.unit ?? 'done'} today`
    : manualPending ? 'Submitted. We review these by hand.' : null;

  // The right-hand button
  let label = 'Complete the task first';
  let enabled = false;
  let tone: 'primary' | 'idle' | 'done' | 'pending' = 'idle';
  if (!p.connected) { label = 'Connect wallet'; }
  else if (p.busy) { label = 'Claiming...'; tone = 'primary'; }
  else if (p.manual) {
    if (manualPending) { label = 'Pending review'; tone = 'pending'; }
    else if (p.manual.visited) { label = 'Submit for review'; enabled = true; tone = 'primary'; }
    else { label = 'View the tweet first'; }
  } else if (done) { label = 'Completed today'; tone = 'done'; }
  else if (ready) { label = `Claim +${p.points} pts`; enabled = true; tone = 'primary'; }
  else if (p.loading) { label = 'Checking your activity...'; }

  const btn = {
    primary: 'bg-[#6D5DF6] text-white hover:bg-[#5B4DE0] active:scale-[0.98]',
    idle: 'bg-[#F3F2FF] text-[#8A90A8]',
    done: 'bg-[#DCFCE7] text-[#15803D]',
    pending: 'bg-[#FEF3C7] text-[#92400E]',
  }[tone];

  const linkCls = 'flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[#D9D6F3] bg-white px-3.5 text-[13px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#F3F2FF]';

  return (
    <article
      data-testid={`task-${p.title.toLowerCase().replace(/[^a-z]+/g, '-')}`}
      className={`rounded-[28px] border bg-white p-4 transition-shadow ${
        ready ? 'border-[#6D5DF6] shadow-[0_10px_30px_rgba(109,93,246,0.22)]' : 'border-[#E7E5F6] shadow-[0_6px_18px_rgba(79,70,229,0.06)]'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${ready ? 'bg-[#FFE3EE] text-[#B4236B]' : done ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#EEF0FF] text-[#4F46E5]'}`}>
          {done ? <CheckCircle2 size={22} aria-hidden /> : <Icon size={22} aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[15px] font-semibold leading-tight text-[#111827]" style={display}>{p.title}</h3>
            <span className="rounded-full bg-[#F3F2FF] px-2 py-0.5 text-[10px] font-semibold text-[#5A6178]">{p.perDay}</span>
            {ready && (
              <span className="flex items-center gap-1 rounded-full bg-[#FFE3EE] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#B4236B]">
                <Sparkles size={10} aria-hidden /> Ready
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] leading-snug text-[#5A6178]">{p.description}</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#FFE3EE] px-2.5 py-1 text-[12px] font-bold tabular-nums text-[#B4236B]">+{p.points} pts</span>
      </div>

      {(pr || sub) && (
        <div className="mt-3 flex items-center justify-between gap-3" aria-live="polite">
          {pr ? <Dots progress={pr} /> : <span />}
          {sub && <span className={`text-[12px] font-medium ${done ? 'text-[#15803D]' : ready ? 'text-[#B4236B]' : 'text-[#5A6178]'}`}>{sub}</span>}
        </div>
      )}

      {p.error && <p className="mt-2 text-[12px] leading-snug text-red-600" role="alert">{p.error}</p>}

      <div className="mt-3 flex items-center gap-2">
        {p.manual ? (
          <a href={p.manual.url} target="_blank" rel="noreferrer" onClick={p.manual.onVisit} className={linkCls}>
            <ExternalLink size={15} aria-hidden /> {p.manual.viewLabel}
          </a>
        ) : p.href ? (
          <Link href={p.href} className={linkCls}>{p.hrefLabel}</Link>
        ) : null}
        <button
          type="button"
          onClick={p.onClaim}
          disabled={!enabled}
          className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-semibold transition-all ${btn} disabled:cursor-default`}
        >
          {p.busy && <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {label}
        </button>
      </div>
    </article>
  );
}
