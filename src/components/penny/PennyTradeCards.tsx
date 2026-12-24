"use client";

import { feesFromGwei, fmtFee, FALLBACK_GWEI } from '@/lib/gasEstimate';
import { ArrowDown, CheckCircle2, Circle, ExternalLink, Loader2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import type { SwapCardData } from '@/lib/penny/swapQuote';
import { BRIDGE_CHAIN_INFO, type BridgeCardData } from '@/lib/penny/bridgeCard';

const display = { fontFamily: 'var(--font-display, Space Grotesk, sans-serif)' } as const;
const EXPLORER = 'https://explorer.arc.io';
const ROUTE_LABEL = { uniswap: 'Uniswap V3', peach: 'Peach' } as const;
const pct = (bips: number) => `${(bips / 100).toFixed(2)}%`;

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-[#5A6178]">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-[#111827]">{children}</dd>
    </div>
  );
}

export const Chip = ({ tone, children }: { tone: 'green' | 'gray'; children: React.ReactNode }) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone === 'green' ? 'bg-[#ECFDF3] text-[#15803D]' : 'bg-[#F3F2FF] text-[#5A6178]'}`}>{children}</span>
);

export const Shell = ({ testId, children }: { testId: string; children: React.ReactNode }) => (
  <div className="ml-10 max-w-[90%] rounded-2xl border border-[#E7E5F6] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]" data-testid={testId}>{children}</div>
);

export function Actions({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <button type="button" onClick={onCancel} className="h-11 rounded-full border border-[#E7E5F6] bg-white text-[14px] font-semibold text-[#374151] transition-colors hover:bg-[#F9FAFB]">Cancel</button>
      <button type="button" onClick={onConfirm} className="h-11 rounded-full bg-[#6D5DF6] text-[14px] font-semibold text-white transition-colors hover:bg-[#5B4BE0]">Confirm</button>
    </div>
  );
}

export const ErrorBox = ({ text }: { text: string }) => (
  <p className="flex gap-1.5 rounded-lg bg-[#FEF2F2] px-2.5 py-2 text-[12px] leading-snug text-[#991B1B]" role="alert">
    <XCircle size={14} className="mt-px shrink-0" aria-hidden />{text}
  </p>
);

/** Estimated network fee for a route, from Arc's live gas price when we have it. */
function routeFee(card: SwapCardData, route: 'uniswap' | 'peach'): string {
  const g = card.gas ?? feesFromGwei(FALLBACK_GWEI, false);
  return fmtFee(route === 'peach' ? g.peachUsdc : g.uniswapUsdc);
}

/** One honest line about what switching to the other route would change. */
function switchHint(card: SwapCardData): string {
  if (!card.other) return '';
  const diff = Number(card.other.netOut) - Number(card.netOut);
  const amount = `${Math.abs(diff).toFixed(Math.abs(diff) < 1 ? 4 : 2)} ${card.toToken}`;
  if (card.other.route === 'peach') {
    return diff > 0
      ? `You'd get about ${amount} more, but the network fee is higher (about ${routeFee(card, 'peach')} USDC).`
      : `Peach isn't better on price here, and its network fee is higher.`;
  }
  return diff < 0
    ? `Lower network fee (about ${routeFee(card, 'uniswap')} USDC), but you'd get about ${amount} less.`
    : `Lower network fee (about ${routeFee(card, 'uniswap')} USDC)${diff > 0 ? ` and about ${amount} more` : ''}.`;
}

/** A swap Penny prepared with a live quote. Nothing moves until the user confirms here AND in their wallet. */
export function SwapCard({
  card, onConfirm, onCancel, onRefresh, onSwitchRoute,
}: {
  card: SwapCardData;
  onConfirm: () => void;
  onCancel: () => void;
  onRefresh: () => void;
  onSwitchRoute?: (route: 'uniswap' | 'peach') => void;
}) {
  const expired = card.status === 'review' && Date.now() > card.expiresAt;
  const busy = card.status === 'approving' || card.status === 'swapping';
  const href = card.explorerUrl || (card.txHash ? `${EXPLORER}/tx/${card.txHash}` : null);

  return (
    <Shell testId="swap-card">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Swap</span>
        {card.status === 'success' && <Chip tone="green">Done</Chip>}
        {card.status === 'cancelled' && <Chip tone="gray">Cancelled</Chip>}
        {expired && <Chip tone="gray">Expired</Chip>}
      </div>

      <div className="mt-1.5 tabular-nums" style={display}>
        <p className="text-[22px] font-bold leading-none tracking-[-0.02em] text-[#111827]">
          {card.amountIn} <span className="text-[14px] font-semibold text-[#5A6178]">{card.fromToken}</span>
        </p>
        <ArrowDown size={16} className="my-1 text-[#8A90A8]" aria-hidden />
        <p className="text-[22px] font-bold leading-none tracking-[-0.02em] text-[#111827]">
          ~{card.netOut} <span className="text-[14px] font-semibold text-[#5A6178]">{card.toToken}</span>
        </p>
      </div>

      <dl className="mt-3 space-y-1.5 text-[13px]">
        <Row label="Route">{ROUTE_LABEL[card.route]}</Row>
        <Row label={card.gas?.live ? 'Network fee (live est.)' : 'Network fee (typical)'}>about {routeFee(card, card.route)} USDC</Row>
        {card.other && <Row label="Other route">{ROUTE_LABEL[card.other.route]} · {card.other.netOut} {card.toToken}</Row>}
        <Row label={`Platform fee (${pct(card.feeBips)})`}>{card.feeAmount} {card.toToken}</Row>
        <Row label="Minimum you get">{card.minNetOut} {card.toToken}</Row>
        <Row label="Network">Arc Mainnet</Row>
      </dl>

      {card.notice && card.status === 'review' && !expired && (
        <p className="mt-2.5 flex gap-1.5 rounded-lg bg-[#FFF7ED] px-2.5 py-2 text-[12px] leading-snug text-[#9A3412]">
          <ShieldAlert size={14} className="mt-px shrink-0" aria-hidden />{card.notice}
        </p>
      )}

      {card.status === 'review' && !expired && (
        <>
          <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">
            Prices can move, so this quote is only good for a couple of minutes. Your wallet will ask you to confirm up to 2 transactions: approving {card.fromToken} (only if needed), then the swap. The network fee is paid in USDC.
          </p>
          {card.other && onSwitchRoute && (
            <button
              type="button"
              onClick={() => onSwitchRoute(card.other!.route)}
              className="mt-2.5 w-full rounded-lg border border-[#E7E5F6] bg-[#F6F5FF] px-2.5 py-2 text-left text-[12px] leading-snug text-[#4F46E5] hover:bg-[#EEF0FF]"
            >
              <span className="font-semibold">Use {ROUTE_LABEL[card.other.route]} instead</span>
              <span className="block text-[#5A6178]">{switchHint(card)}</span>
            </button>
          )}
          <Actions onCancel={onCancel} onConfirm={onConfirm} />
        </>
      )}

      {expired && (
        <div className="mt-3 space-y-2">
          <p className="text-[12px] leading-snug text-[#5A6178]">This quote is too old to use.</p>
          <button type="button" onClick={onRefresh} className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#D6D3FF] bg-white text-[13px] font-semibold text-[#4F46E5] hover:bg-[#EEF0FF]">
            <RefreshCw size={14} aria-hidden /> Get a new quote
          </button>
        </div>
      )}

      {card.status === 'refreshing' && (
        <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#4F46E5]" role="status">
          <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> Getting a fresh quote...
        </p>
      )}

      {busy && (
        <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#4F46E5]" role="status">
          <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden />
          {card.status === 'approving' ? `Approve ${card.fromToken} in your wallet...` : 'Confirm the swap in your wallet...'}
        </p>
      )}

      {card.status === 'success' && (
        <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
          <span className="flex items-center gap-1.5 font-medium text-[#15803D]"><CheckCircle2 size={16} aria-hidden /> Swap complete</span>
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-[#4F46E5] hover:underline">
              View <ExternalLink size={13} aria-hidden />
            </a>
          )}
        </div>
      )}

      {card.status === 'cancelled' && <p className="mt-3 text-[12px] text-[#5A6178]">Nothing was swapped.</p>}

      {card.status === 'error' && (
        <div className="mt-3 space-y-2">
          <ErrorBox text={card.error ?? "That didn't go through."} />
          {!card.error?.includes('closed while') && (
            <button type="button" onClick={onRefresh} className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#D6D3FF] bg-white text-[13px] font-semibold text-[#4F46E5] hover:bg-[#EEF0FF]">
              <RefreshCw size={14} aria-hidden /> Get a new quote
            </button>
          )}
        </div>
      )}
    </Shell>
  );
}

const STEP_LABEL = (card: BridgeCardData, name: string) =>
  name === 'approve' ? 'Approve USDC'
    : name === 'burn' ? `Send from ${BRIDGE_CHAIN_INFO[card.fromChain].label}`
    : name === 'fetchAttestation' ? 'Wait for Circle to confirm'
    : name === 'mint' ? `Receive on ${BRIDGE_CHAIN_INFO[card.toChain].label}` : name;

/** A bridge Penny prepared. Nothing moves until the user confirms here AND in their wallet. */
export function BridgeCard({
  card, onConfirm, onCancel, onRetry,
}: {
  card: BridgeCardData;
  onConfirm: () => void;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const from = BRIDGE_CHAIN_INFO[card.fromChain];
  const to = BRIDGE_CHAIN_INFO[card.toChain];
  const expired = card.status === 'review' && Date.now() - card.createdAt > 10 * 60_000;
  const srcHref = card.srcExplorerUrl || (card.srcTxHash ? `${from.explorer}/tx/${card.srcTxHash}` : null);
  const dstHref = card.dstExplorerUrl || (card.dstTxHash ? `${to.explorer}/tx/${card.dstTxHash}` : null);

  return (
    <Shell testId="bridge-card">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Bridge USDC</span>
        {card.status === 'success' && <Chip tone="green">Done</Chip>}
        {card.status === 'cancelled' && <Chip tone="gray">Cancelled</Chip>}
        {expired && <Chip tone="gray">Expired</Chip>}
      </div>

      <p className="mt-1.5 text-[28px] font-bold leading-none tracking-[-0.02em] text-[#111827] tabular-nums" style={display}>
        {card.amount} <span className="text-[15px] font-semibold text-[#5A6178]">USDC</span>
      </p>

      <dl className="mt-3 space-y-1.5 text-[13px]">
        <Row label="From">{from.label}</Row>
        <Row label="To">{to.label}</Row>
        {card.feeAmount && <Row label={`Platform fee (${pct(card.feeBips)})`}>{card.feeAmount} USDC, added on top</Row>}
        <Row label="Total from your wallet">{card.total} USDC</Row>
      </dl>

      {card.status === 'review' && !expired && (
        <>
          <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">
            Your wallet may switch to {from.label} first. You&apos;ll then confirm up to 3 steps: approve USDC, send it from {from.label}, and receive it on {to.label}. You can only bridge USDC here.
          </p>
          <Actions onCancel={onCancel} onConfirm={onConfirm} />
        </>
      )}

      {expired && <p className="mt-3 text-[12px] leading-snug text-[#5A6178]">This request is too old. Ask me again and I&apos;ll set it up fresh.</p>}

      {card.status === 'bridging' && (
        <div className="mt-3" role="status">
          <p className="flex items-center gap-2 text-[13px] font-medium text-[#4F46E5]">
            <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> Bridging... confirm each prompt in your wallet.
          </p>
          {card.steps && card.steps.length > 0 && (
            <ul className="mt-2 space-y-1.5 text-[12px] text-[#374151]">
              {card.steps.map((s) => (
                <li key={s.name} className="flex items-center gap-2">
                  {s.state === 'success' ? <CheckCircle2 size={14} className="text-[#15803D]" aria-hidden />
                    : s.state === 'active' ? <Loader2 size={14} className="animate-spin text-[#4F46E5] motion-reduce:animate-none" aria-hidden />
                    : s.state === 'error' ? <XCircle size={14} className="text-[#B42318]" aria-hidden />
                    : <Circle size={14} className="text-[#C4C8D8]" aria-hidden />}
                  {STEP_LABEL(card, s.name)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {card.status === 'success' && (
        <div className="mt-3 space-y-1.5 text-[13px]">
          <span className="flex items-center gap-1.5 font-medium text-[#15803D]"><CheckCircle2 size={16} aria-hidden /> Bridge complete</span>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {srcHref && <a href={srcHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-[#4F46E5] hover:underline">Sent on {from.label} <ExternalLink size={13} aria-hidden /></a>}
            {dstHref && <a href={dstHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-[#4F46E5] hover:underline">Received on {to.label} <ExternalLink size={13} aria-hidden /></a>}
          </div>
        </div>
      )}

      {card.status === 'cancelled' && <p className="mt-3 text-[12px] text-[#5A6178]">Nothing was moved.</p>}

      {card.status === 'error' && (
        <div className="mt-3 space-y-2">
          <ErrorBox text={card.error ?? "That didn't go through."} />
          {!card.error?.includes('closed while') && (
            <button type="button" onClick={onRetry} className="h-10 w-full rounded-full border border-[#D6D3FF] bg-white text-[13px] font-semibold text-[#4F46E5] hover:bg-[#EEF0FF]">Review again</button>
          )}
        </div>
      )}
    </Shell>
  );
}
