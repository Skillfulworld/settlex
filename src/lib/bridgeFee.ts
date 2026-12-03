import { isAddress } from 'viem';

/**
 * Platform fee on bridges, charged with Circle App Kit's `customFee` option.
 *
 * The fee is an absolute USDC amount added on top of the transfer: the wallet
 * pays `amount + fee` on the source chain, the full `amount` is bridged, and the
 * kit splits the fee between Circle (10%) and the recipient wallet (90%).
 * USDC routes only. Amounts here are USDC with 6 decimals, handled as integers.
 */

const MICRO = BigInt(1_000_000);
const MAX_BRIDGE_FEE_BIPS = 500; // 5% hard ceiling for any misconfiguration

export type BridgeFeeConfig = { bips: number; recipient: string };

/** Fee config from public env. Returns null (no fee) when unset or invalid. */
export function getBridgeFeeConfig(): BridgeFeeConfig | null {
  const bips = Number(process.env.NEXT_PUBLIC_BRIDGE_FEE_BIPS ?? '0');
  const recipient = process.env.NEXT_PUBLIC_SWAP_FEE_RECIPIENT ?? '';
  if (!Number.isInteger(bips) || bips <= 0 || bips > MAX_BRIDGE_FEE_BIPS) return null;
  if (!isAddress(recipient)) return null;
  return { bips, recipient };
}

/** "1.5" -> 1500000n (extra decimals are cut off, never rounded up). */
export function toMicro(s: string): bigint {
  const [whole = '0', frac = ''] = s.split('.');
  const f = (frac + '000000').slice(0, 6);
  return BigInt(whole || '0') * MICRO + BigInt(f || '0');
}

export function fromMicro(n: bigint): string {
  return `${n / MICRO}.${(n % MICRO).toString().padStart(6, '0')}`;
}

/** Fee for a given amount, as a 6-decimal USDC string (rounds down). */
export function bridgeFee(amount: string, bips: number): string {
  if (!amount || !/^\d*\.?\d*$/.test(amount)) return fromMicro(BigInt(0));
  return fromMicro((toMicro(amount) * BigInt(bips)) / BigInt(10000));
}

/** Largest amount such that amount + fee still fits inside `balance`. */
export function maxAfterFee(balance: string, bips: number): string {
  const b = toMicro(balance);
  return fromMicro((b * BigInt(10000)) / BigInt(10000 + bips));
}
