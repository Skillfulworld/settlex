"use client";

import { useState } from 'react';
import { CheckCircle2, Copy, Check, ExternalLink, Loader2, Sparkles, XCircle } from 'lucide-react';
import type { CheckInCardData, ContactCardData } from '@/lib/penny/accountInfo';
import { CARD_LIFETIME_MS } from '@/lib/penny/sendResolve';
import { Actions, Chip, ErrorBox, Row, Shell } from './PennyTradeCards';

const display = { fontFamily: 'var(--font-display, Space Grotesk, sans-serif)' } as const;
const EXPLORER = 'https://explorer.arc.io';

/** The daily check-in Penny prepared. Nothing happens until the user confirms here AND in their wallet. */
export function CheckInCard({
  card, onConfirm, onCancel, onRetry,
}: { card: CheckInCardData; onConfirm: () => void; onCancel: () => void; onRetry: () => void }) {
  const expired = card.status === 'review' && Date.now() - card.createdAt > CARD_LIFETIME_MS;
  const busy = card.status === 'approving' || card.status === 'confirming';
  const total = card.reward + card.bonus;

  return (
    <Shell testId="checkin-card">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Daily check-in</span>
        {card.status === 'success' && <Chip tone="green">Done</Chip>}
        {card.status === 'cancelled' && <Chip tone="gray">Cancelled</Chip>}
      </div>

      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-[28px] font-bold leading-none tabular-nums text-[#111827]" style={display}>+{total}</span>
        <span className="text-[14px] font-medium text-[#5A6178]">points</span>
      </div>
      {card.bonus > 0 && (
        <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-[#FFF1F7] px-2.5 py-1.5 text-[12px] font-medium text-[#B4236B]">
          <Sparkles size={13} aria-hidden /> Includes the {card.bonus}-point 30-day streak bonus
        </p>
      )}

      <dl className="mt-3 space-y-1.5 text-[13px]">
        <Row label="Today">{card.dayLabel}</Row>
        <Row label="Streak after">{card.newStreak} {card.newStreak === 1 ? 'day' : 'days'}</Row>
        <Row label="Fee">{card.fee} USDC <span className="text-[#5A6178]">plus a small network fee</span></Row>
      </dl>

      {card.status === 'review' && !expired && (
        <>
          <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">Your wallet will ask you to confirm up to 2 transactions: approving the {card.fee} USDC fee (only if needed), then the check-in.</p>
          <Actions onCancel={onCancel} onConfirm={onConfirm} />
        </>
      )}
      {card.status === 'review' && expired && <p className="mt-3 text-[12px] text-[#5A6178]">This request expired. Ask me to check you in again.</p>}
      {busy && (
        <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#374151]" role="status">
          <Loader2 size={16} className="animate-spin text-[#6D5DF6]" aria-hidden />
          {card.status === 'approving' ? `Step 1 of 2: approve the ${card.fee} USDC fee in your wallet…` : 'Confirm the check-in in your wallet…'}
        </p>
      )}
      {card.status === 'success' && (
        <div className="mt-3 space-y-1.5">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#15803D]"><CheckCircle2 size={16} aria-hidden /> Checked in</p>
          {card.txHash && (
            <a href={`${EXPLORER}/tx/${card.txHash}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6D5DF6] hover:underline">
              View on explorer <ExternalLink size={12} aria-hidden />
            </a>
          )}
        </div>
      )}
      {card.status === 'cancelled' && <p className="mt-3 flex items-center gap-1.5 text-[12px] text-[#5A6178]"><XCircle size={14} aria-hidden /> Cancelled. You have not checked in.</p>}
      {card.status === 'error' && (
        <div className="mt-3 space-y-2">
          <ErrorBox text={card.error ?? "The check-in didn't go through."} />
          <button type="button" onClick={onRetry} className="h-10 w-full rounded-full border border-[#E7E5F6] bg-white text-[13px] font-semibold text-[#374151] hover:bg-[#F9FAFB]">Try again</button>
        </div>
      )}
    </Shell>
  );
}

/** A contact's saved wallet address(es). The app shows them here; Penny's AI never sees them. */
export function ContactCard({ card }: { card: ContactCardData }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (address: string) => {
    try { await navigator.clipboard.writeText(address); setCopied(address); setTimeout(() => setCopied((c) => (c === address ? null : c)), 1600); } catch { /* clipboard blocked */ }
  };
  return (
    <Shell testId="contact-card">
      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Saved wallets</span>
      <p className="mt-1 text-[18px] font-bold text-[#111827]" style={display}>{card.name}</p>
      <ul className="mt-2.5 space-y-2.5">
        {card.wallets.map((w) => (
          <li key={w.address} className="rounded-xl bg-[#F6F5FF] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#111827]">{w.label}{w.isDefault && <Chip tone="green">Default</Chip>}</span>
              <button
                type="button"
                onClick={() => void copy(w.address)}
                aria-label={`Copy ${w.label} address`}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E7E5F6] bg-white px-2.5 text-[12px] font-semibold text-[#374151] hover:bg-[#F9FAFB]"
              >
                {copied === w.address ? <><Check size={13} className="text-[#15803D]" aria-hidden /> Copied</> : <><Copy size={13} aria-hidden /> Copy</>}
              </button>
            </div>
            <p className="mt-1.5 break-all font-mono text-[12px] leading-snug text-[#374151]" data-testid="contact-address">{w.address}</p>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
