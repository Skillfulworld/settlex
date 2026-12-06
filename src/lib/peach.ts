/**
 * Peach Arc Aggregator — shared types and safety checks (Arc Mainnet only).
 *
 * Peach returns a signed, ready-to-send transaction for its Execution Router. We never
 * trust it blindly: the destination, payer/recipient, value and fee terms are checked
 * on the server before the quote is returned, and the destination is checked again in
 * the browser before any approval or signature.
 */
import type { Hex } from 'viem';

export const PEACH_API = 'https://api.peach.ag/arc'; // arc-studio-allow-onchain-literal
/** Execution Router V2 on Arc Mainnet (Peach docs: Contract Address; GET /router/status). */
export const PEACH_ROUTER_V2 = '0xb3401Af65D38cc51cAeC2DaC2D75cbC33525023d' as Hex; // arc-studio-allow-onchain-literal

/** Seconds a prepared Peach transaction stays valid. */
export const PEACH_DEADLINE_SECS = 300;
/** Re-quote (and ask the user to confirm again) when fewer seconds than this remain. */
export const PEACH_MIN_SECS_LEFT = 45;

export type PeachQuote = {
  amountIn: string;
  /** Output before the platform fee */
  grossOut: string;
  /** Output after the platform fee (what the user receives, before slippage) */
  netOut: string;
  /** Minimum the user receives, after fee and slippage (signed into the calldata) */
  minNetOut: string;
  feeBips: number;
  feeAmount: string;
  /** Share of the fee Peach keeps, in basis points of the fee (e.g. 2000 = 20%) */
  protocolCutBps: number;
  slippageBps: number;
  quoteTs: number;
  deadlineSecs: number;
  tx: { to: Hex; data: Hex; value: string };
};

export function sameAddress(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** Browser-side guard run right before approving or sending a Peach transaction. */
export function assertPeachTx(q: PeachQuote, user: string): void {
  if (!sameAddress(q.tx.to, PEACH_ROUTER_V2)) throw new Error('Peach route rejected: unexpected router address.');
  if (q.tx.value !== '0') throw new Error('Peach route rejected: unexpected native value.');
  if (!/^0x[0-9a-fA-F]+$/.test(q.tx.data)) throw new Error('Peach route rejected: invalid calldata.');
  if (!user) throw new Error('Connect a wallet first.');
  if (BigInt(q.minNetOut) <= BigInt(0)) throw new Error('Peach route rejected: no minimum output.');
}

/** Seconds of validity left on a quote (can be negative). */
export function peachSecsLeft(q: PeachQuote, now = Date.now()): number {
  return Math.floor((q.quoteTs + q.deadlineSecs * 1000 - now) / 1000);
}
