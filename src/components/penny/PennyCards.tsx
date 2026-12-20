"use client";

import { CheckCircle2, ExternalLink, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { isExpired, shortAddr, type SendCardData } from '@/lib/penny/sendResolve';

const display = { fontFamily: 'var(--font-display, Space Grotesk, sans-serif)' } as const;
const EXPLORER = 'https://explorer.arc.io';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-[#5A6178]">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-[#111827]">{children}</dd>
    </div>
  );
}

/** A payment Penny prepared. Nothing moves until the user confirms here AND in their wallet. */
export function SendCard({
  card, onConfirm, onCancel, onRetry,
}: {
  card: SendCardData;
  onConfirm: () => void;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const expired = isExpired(card);
  const isNew = !card.contactName;
  const large = Number(card.amount) >= 1000;
  const explorerHref = card.explorerUrl || (card.txHash ? `${EXPLORER}/tx/${card.txHash}` : null);

  return (
    <div className="ml-10 max-w-[90%] rounded-2xl border border-[#E7E5F6] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]" data-testid="send-card">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Send USDC</span>
        {card.status === 'success' && <span className="rounded-full bg-[#ECFDF3] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">Sent</span>}
        {card.status === 'cancelled' && <span className="rounded-full bg-[#F3F2FF] px-2 py-0.5 text-[11px] font-semibold text-[#5A6178]">Cancelled</span>}
        {(card.status === 'review' && expired) && <span className="rounded-full bg-[#F3F2FF] px-2 py-0.5 text-[11px] font-semibold text-[#5A6178]">Expired</span>}
      </div>

      <p className="mt-1.5 text-[28px] font-bold leading-none tracking-[-0.02em] text-[#111827] tabular-nums" style={display}>
        {card.amount} <span className="text-[15px] font-semibold text-[#5A6178]">USDC</span>
      </p>

      <dl className="mt-3 space-y-1.5 text-[13px]">
        <Row label="To">{card.contactName ?? 'New address'}</Row>
        {card.walletLabel && <Row label="Wallet">{card.walletLabel.split(' · ')[0]}</Row>}
        <Row label="Address">
          <span className="font-mono text-[12px] break-all" title={card.address}>{isNew ? card.address : shortAddr(card.address)}</span>
        </Row>
        <Row label="Network">Arc Mainnet</Row>
      </dl>

      {isNew && card.status === 'review' && !expired && (
        <p className="mt-2.5 flex gap-1.5 rounded-lg bg-[#FFF7ED] px-2.5 py-2 text-[12px] leading-snug text-[#9A3412]">
          <ShieldAlert size={14} className="mt-px shrink-0" aria-hidden />
          This address isn&apos;t in your contacts. Check every character before you confirm.
        </p>
      )}
      {large && card.status === 'review' && !expired && (
        <p className="mt-2 flex gap-1.5 rounded-lg bg-[#FFF7ED] px-2.5 py-2 text-[12px] leading-snug text-[#9A3412]">
          <ShieldAlert size={14} className="mt-px shrink-0" aria-hidden />
          This is a large amount. Double-check the details.
        </p>
      )}

      {card.status === 'review' && !expired && (
        <>
          <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">
            Your wallet will ask you to confirm 1 transaction. The network fee is paid in USDC.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={onCancel} className="h-11 rounded-full border border-[#E7E5F6] bg-white text-[14px] font-semibold text-[#374151] transition-colors hover:bg-[#F9FAFB]">
              Cancel
            </button>
            <button type="button" onClick={onConfirm} className="h-11 rounded-full bg-[#6D5DF6] text-[14px] font-semibold text-white transition-colors hover:bg-[#5B4BE0]">
              Confirm
            </button>
          </div>
        </>
      )}

      {card.status === 'review' && expired && (
        <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">This request is too old. Ask me again and I&apos;ll set it up fresh.</p>
      )}

      {card.status === 'sending' && (
        <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#4F46E5]" role="status">
          <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden />
          Waiting for you to confirm in your wallet...
        </p>
      )}

      {card.status === 'success' && (
        <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
          <span className="flex items-center gap-1.5 font-medium text-[#15803D]"><CheckCircle2 size={16} aria-hidden /> Payment sent</span>
          {explorerHref && (
            <a href={explorerHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-[#4F46E5] hover:underline">
              View <ExternalLink size={13} aria-hidden />
            </a>
          )}
        </div>
      )}

      {card.status === 'cancelled' && <p className="mt-3 text-[12px] text-[#5A6178]">Nothing was sent.</p>}

      {card.status === 'error' && (
        <div className="mt-3 space-y-2">
          <p className="flex gap-1.5 rounded-lg bg-[#FEF2F2] px-2.5 py-2 text-[12px] leading-snug text-[#991B1B]" role="alert">
            <XCircle size={14} className="mt-px shrink-0" aria-hidden />
            {card.error ?? "That didn't go through."}
          </p>
          {!expired && !card.error?.includes('closed while') && (
            <button type="button" onClick={onRetry} className="h-10 w-full rounded-full border border-[#D6D3FF] bg-white text-[13px] font-semibold text-[#4F46E5] hover:bg-[#EEF0FF]">
              Review again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
