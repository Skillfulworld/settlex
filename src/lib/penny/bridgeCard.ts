/**
 * Bridge cards for Penny: checks a bridge request and builds the card the user reviews.
 * The platform fee is added on top of the amount (the same rule the Bridge screen uses).
 */
import { getBridgeFeeConfig, bridgeFee, toMicro, fromMicro } from '@/lib/bridgeFee';
import type { BridgeAction, BridgeChainName } from './tradeActions';

export const BRIDGE_CHAIN_INFO: Record<BridgeChainName, { label: string; chainId: number; explorer: string }> = {
  Arc:       { label: 'Arc Mainnet', chainId: 5042,  explorer: 'https://explorer.arc.io' },
  Ethereum:  { label: 'Ethereum',    chainId: 1,     explorer: 'https://etherscan.io' },
  Base:      { label: 'Base',        chainId: 8453,  explorer: 'https://basescan.org' },
  Arbitrum:  { label: 'Arbitrum',    chainId: 42161, explorer: 'https://arbiscan.io' },
  Optimism:  { label: 'Optimism',    chainId: 10,    explorer: 'https://optimistic.etherscan.io' },
  Polygon:   { label: 'Polygon',     chainId: 137,   explorer: 'https://polygonscan.com' },
  Avalanche: { label: 'Avalanche',   chainId: 43114, explorer: 'https://snowtrace.io' },
};

export type BridgeStatus = 'review' | 'bridging' | 'success' | 'error' | 'cancelled';

export interface BridgeStepInfo { name: string; state: 'pending' | 'active' | 'success' | 'error'; txHash?: string; explorerUrl?: string }

export interface BridgeCardData {
  kind: 'bridge';
  fromChain: BridgeChainName;
  toChain: BridgeChainName;
  amount: string;
  /** Platform fee in USDC added on top ("0.002"), or null when no fee is configured. */
  feeAmount: string | null;
  feeBips: number;
  feeRecipient: string | null;
  /** amount + fee, what leaves the user's wallet. */
  total: string;
  status: BridgeStatus;
  steps?: BridgeStepInfo[];
  srcTxHash?: string | null;
  dstTxHash?: string | null;
  srcExplorerUrl?: string | null;
  dstExplorerUrl?: string | null;
  error?: string;
  createdAt: number;
}

export type BridgeResolution = { type: 'text'; text: string } | { type: 'card'; card: BridgeCardData };

const trimZeros = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

export function buildBridgeCard(
  action: BridgeAction,
  ctx: { usdcOnArc: string | null; now?: number },
): BridgeResolution {
  const cfg = getBridgeFeeConfig();
  const feeStr = cfg ? bridgeFee(action.amount, cfg.bips) : '0.000000';
  const hasFee = !!cfg && toMicro(feeStr) > BigInt(0);
  const totalMicro = toMicro(action.amount) + (hasFee ? toMicro(feeStr) : BigInt(0));

  if (action.fromChain === 'Arc' && ctx.usdcOnArc !== null && totalMicro > toMicro(ctx.usdcOnArc)) {
    const need = trimZeros(fromMicro(totalMicro));
    return {
      type: 'text',
      text: `You have ${ctx.usdcOnArc} USDC on Arc, and this bridge needs ${need} USDC (${action.amount} plus the ${hasFee ? trimZeros(feeStr) + ' USDC ' : ''}fee). Try a smaller amount.`,
    };
  }

  return {
    type: 'card',
    card: {
      kind: 'bridge',
      fromChain: action.fromChain,
      toChain: action.toChain,
      amount: action.amount,
      feeAmount: hasFee ? trimZeros(feeStr) : null,
      feeBips: hasFee && cfg ? cfg.bips : 0,
      feeRecipient: hasFee && cfg ? cfg.recipient : null,
      total: trimZeros(fromMicro(totalMicro)),
      status: 'review',
      createdAt: ctx.now ?? Date.now(),
    },
  };
}

/** Friendly text for the usual bridge failures. */
export function friendlyBridgeError(err: unknown, card: Pick<BridgeCardData, 'fromChain' | 'toChain'>): string {
  const msg = (err as Error)?.message ?? 'The bridge failed.';
  const lower = msg.toLowerCase();
  if (lower.includes('user rejected') || lower.includes('user denied')) return 'You rejected it in your wallet.';
  if (lower.includes('insufficient')) return 'Not enough USDC or gas for this bridge.';
  if (lower.includes('route') || lower.includes('chain')) return `That route isn't supported: ${BRIDGE_CHAIN_INFO[card.fromChain].label} to ${BRIDGE_CHAIN_INFO[card.toChain].label}.`;
  return msg.length > 200 ? `${msg.slice(0, 200)}…` : msg;
}
