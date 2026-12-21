/** Logo files in /public/branding for each supported chain (the same ones the Bridge uses). */
const LOGOS: Record<number, string> = {
  5042: '/branding/arc.png',
  1: '/branding/ethereum.png',
  10: '/branding/optimism.png',
  137: '/branding/polygon.png',
  8453: '/branding/base.png',
  42161: '/branding/arbitrum.png',
  43114: '/branding/avalanche.png',
};

/** Accepts what wallets report: a hex string ("0xa4b1"), a decimal string ("42161") or a number. */
export function chainIdToNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const v = value.trim().toLowerCase();
  const n = v.startsWith('0x') ? parseInt(v, 16) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The logo for a chain, or null when we do not have one (test networks, unknown chains). */
export function chainLogoFor(value: string | number | null | undefined): string | null {
  const n = chainIdToNumber(value);
  return n !== null ? LOGOS[n] ?? null : null;
}
