/**
 * Network-fee estimates for the two swap routes.
 * Arc charges gas in USDC: fee = gas used x gas price. The gas price is read live from Arc;
 * the gas each route uses is what real SettleX swaps measured on-chain (Uniswap about 160k, Peach about 500k).
 */
export const GAS_UNITS = { uniswap: 160_000, peach: 500_000 } as const;
export const ARC_MIN_GWEI = 20;       // Arc's minimum gas price
export const FALLBACK_GWEI = 25;      // used only if the live price can't be read

export interface GasEstimate {
  gwei: number;
  uniswapUsdc: number;
  peachUsdc: number;
  /** true when the gas price was read from Arc just now */
  live: boolean;
}

/** gas price in gwei -> estimated fee for each route, in USDC */
export function feesFromGwei(gwei: number, live: boolean): GasEstimate {
  const g = Math.max(ARC_MIN_GWEI, Number.isFinite(gwei) ? gwei : FALLBACK_GWEI);
  const usdc = (units: number) => (units * g) / 1e9; // gas x gwei -> 1e-9 USDC units
  return { gwei: g, uniswapUsdc: usdc(GAS_UNITS.uniswap), peachUsdc: usdc(GAS_UNITS.peach), live };
}

/** "0.0040", or "<0.0001" for tiny values */
export function fmtFee(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  return n < 0.0001 ? '<0.0001' : n.toFixed(4);
}

/** Ask our server for the live estimate. Returns null on any problem (the UI then shows typical numbers). */
export async function fetchGasEstimate(doFetch: typeof fetch = fetch): Promise<GasEstimate | null> {
  try {
    const r = await doFetch('/api/swap/gas', { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    if (typeof j?.gwei !== 'number') return null;
    return feesFromGwei(j.gwei, j.live === true);
  } catch {
    return null;
  }
}
