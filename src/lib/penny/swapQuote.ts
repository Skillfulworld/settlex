/**
 * Swap quotes for Penny.
 *
 * Asks the same two routes as the Swap screen (Uniswap V3 and Peach), picks the one that gives the
 * user more after the platform fee, and returns a card for the chat. The raw quotes are kept on the
 * card so the executor can use exactly what the user was shown.
 */
import { fetchGasEstimate } from '@/lib/gasEstimate';
import { formatUnits, parseUnits, type Hex } from 'viem';
import type { PeachQuote } from '@/lib/peach';
import { SWAP_TOKENS, type SwapToken } from './tradeActions';

export type SwapRouteKind = 'uniswap' | 'peach';

/** What /api/swap/quote returns (the same shape the Swap screen uses). */
export interface UniswapQuote {
  fromToken: string; toToken: string;
  tokenInAddress: Hex; tokenOutAddress: Hex;
  inDecimals: number; outDecimals: number;
  amountIn: string; amountOut: string; minAmountOut: string;
  platformFeeBips: number; platformFeeAmount: string;
  netAmountOut: string; minNetAmountOut: string;
  fee: number;
}

export type SwapStatus = 'review' | 'refreshing' | 'approving' | 'swapping' | 'success' | 'error' | 'cancelled';

export interface SwapCardData {
  kind: 'swap';
  fromToken: SwapToken;
  toToken: SwapToken;
  /** What the user pays, as shown ("10"). */
  amountIn: string;
  route: SwapRouteKind;
  /** What the user receives after the platform fee, as shown. */
  netOut: string;
  feeAmount: string;
  feeBips: number;
  minNetOut: string;
  /** Estimated network fee for each route (USDC), from Arc's live gas price when available. */
  gas?: { uniswapUsdc: number; peachUsdc: number; live: boolean };
  /** The other route's result, for the comparison line (if both answered). */
  other?: { route: SwapRouteKind; netOut: string };
  uniswap: UniswapQuote | null;
  peach: PeachQuote | null;
  status: SwapStatus;
  txHash?: string | null;
  explorerUrl?: string | null;
  error?: string;
  /** A short note shown on the card (for example after the prices were refreshed). */
  notice?: string;
  /** When the card was made / when the quote should be thrown away (the user must ask again). */
  createdAt: number;
  expiresAt: number;
}

/** A quote is valid for this long. Peach's own transaction can expire sooner (checked when confirming). */
export const SWAP_CARD_TTL_MS = 2 * 60_000;

/** "1234.5600" -> "1,234.56", up to 6 decimals, no trailing zeros. */
export function fmtUnits(raw: string | bigint, decimals: number, maxDp = 6): string {
  const text = formatUnits(typeof raw === 'bigint' ? raw : BigInt(raw), decimals);
  const [w, f = ''] = text.split('.');
  const frac = f.slice(0, maxDp).replace(/0+$/, '');
  const whole = Number(w).toLocaleString('en-US');
  return frac ? `${whole}.${frac}` : whole;
}

/** "Half my USDC": a share of a balance, rounded down to the token's precision. */
export function amountFromPercent(balance: string, percent: number, decimals: number): string | null {
  const bal = parseUnits(balance as `${number}`, decimals);
  const part = (bal * BigInt(percent)) / BigInt(100);
  if (part <= BigInt(0)) return null;
  const text = formatUnits(part, decimals);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

export type SwapQuoteResult = { ok: true; card: SwapCardData } | { ok: false; error: string };

type Fetch = typeof fetch;

export async function fetchSwapCard(
  input: { fromToken: SwapToken; toToken: SwapToken; amount: string; userAddress: string },
  doFetch: Fetch = fetch,
  now: number = Date.now(),
  prefer?: SwapRouteKind,
): Promise<SwapQuoteResult> {
  const body = JSON.stringify({ fromToken: input.fromToken, toToken: input.toToken, amount: input.amount, userAddress: input.userAddress });
  const post = (url: string) => doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

  // Ask both routes at once. Peach is optional: if it fails, Uniswap works on its own.
  const gasPromise = fetchGasEstimate(doFetch as typeof fetch);
  const [uniRes, peachRes] = await Promise.allSettled([
    post('/api/swap/quote').then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json() })),
    post('/api/swap/peach').then((r) => r.json()),
  ]);
  const gasEst = await gasPromise;
  const uni = uniRes.status === 'fulfilled' && uniRes.value.ok ? (uniRes.value.data as UniswapQuote) : null;
  const peach = peachRes.status === 'fulfilled' && peachRes.value?.available ? (peachRes.value.quote as PeachQuote) : null;

  if (!uni && !peach) {
    const reason = uniRes.status === 'fulfilled' ? uniRes.value.data?.error : null;
    return { ok: false, error: typeof reason === 'string' && reason ? reason : "I couldn't get a quote for that swap right now." };
  }

  const outDecimals = SWAP_TOKENS[input.toToken];
  // Uniswap first: it uses far less network gas. Peach is the default only when Uniswap has no route,
  // or when the caller (a refresh) asks to keep the route the user already picked.
  const useRoute: SwapRouteKind =
    prefer === 'peach' && peach ? 'peach' : prefer === 'uniswap' && uni ? 'uniswap' : uni ? 'uniswap' : 'peach';
  const view = routeView(useRoute, uni, peach, outDecimals);

  return {
    ok: true,
    card: {
      kind: 'swap',
      fromToken: input.fromToken,
      toToken: input.toToken,
      amountIn: input.amount,
      ...view,
      ...(gasEst ? { gas: { uniswapUsdc: gasEst.uniswapUsdc, peachUsdc: gasEst.peachUsdc, live: gasEst.live } } : {}),
      uniswap: uni,
      peach,
      status: 'review',
      createdAt: now,
      expiresAt: now + SWAP_CARD_TTL_MS,
    },
  };
}


/** The display fields for one route (and the other route, for the comparison). */
function routeView(route: SwapRouteKind, uni: UniswapQuote | null, peach: PeachQuote | null, outDecimals: number) {
  const chosen =
    route === 'peach'
      ? { net: peach!.netOut, fee: peach!.feeAmount, bips: peach!.feeBips, min: peach!.minNetOut }
      : { net: uni!.netAmountOut, fee: uni!.platformFeeAmount, bips: uni!.platformFeeBips, min: uni!.minNetAmountOut };
  const otherRoute: SwapRouteKind = route === 'peach' ? 'uniswap' : 'peach';
  const otherNet = route === 'peach' ? uni?.netAmountOut : peach?.netOut;
  return {
    route,
    netOut: fmtUnits(chosen.net, outDecimals),
    feeAmount: fmtUnits(chosen.fee, outDecimals),
    feeBips: Number(chosen.bips) || 0,
    minNetOut: fmtUnits(chosen.min, outDecimals),
    other: otherNet ? { route: otherRoute, netOut: fmtUnits(otherNet, outDecimals) } : undefined,
  };
}

/** Switch a card to the other route (only when that route has a quote). */
export function selectSwapRoute(card: SwapCardData, route: SwapRouteKind): Partial<SwapCardData> | null {
  if (route === card.route) return null;
  if (route === 'uniswap' && !card.uniswap) return null;
  if (route === 'peach' && !card.peach) return null;
  return routeView(route, card.uniswap, card.peach, SWAP_TOKENS[card.toToken]);
}
