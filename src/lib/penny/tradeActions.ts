/**
 * Swap and bridge requests from the AI.
 *
 * Like sends, the AI only asks: it names tokens, chains and an amount. These checks make sure
 * the request is sensible before the browser shows a card. Nothing here moves money.
 */

export const SWAP_TOKENS = { USDC: 6, EURC: 6, cirBTC: 8 } as const;
export type SwapToken = keyof typeof SWAP_TOKENS;

export const BRIDGE_CHAIN_NAMES = ['Arc', 'Ethereum', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche'] as const;
export type BridgeChainName = (typeof BRIDGE_CHAIN_NAMES)[number];

export const PREPARE_SWAP = 'prepare_swap';
export const PREPARE_BRIDGE = 'prepare_bridge';
export const PREPARE_CHECKIN = 'prepare_checkin';
export const GET_CONTACT_DETAILS = 'get_contact_details';

export interface SwapAction {
  type: 'prepare_swap';
  fromToken: SwapToken;
  toToken: SwapToken;
  /** Exactly one of amount / percent is set. */
  amount?: string;
  percent?: 25 | 50 | 75 | 100;
}

export interface BridgeAction {
  type: 'prepare_bridge';
  fromChain: BridgeChainName;
  toChain: BridgeChainName;
  amount: string;
}

const TOKEN_ALIASES: Record<string, SwapToken> = {
  usdc: 'USDC', 'usd coin': 'USDC',
  eurc: 'EURC', 'euro coin': 'EURC', euro: 'EURC',
  cirbtc: 'cirBTC', 'cir btc': 'cirBTC', 'cir-btc': 'cirBTC', btc: 'cirBTC',
};

const CHAIN_ALIASES: Record<string, BridgeChainName> = {
  arc: 'Arc', 'arc mainnet': 'Arc', 'arc network': 'Arc',
  ethereum: 'Ethereum', eth: 'Ethereum', mainnet: 'Ethereum',
  base: 'Base',
  arbitrum: 'Arbitrum', arb: 'Arbitrum', 'arbitrum one': 'Arbitrum',
  optimism: 'Optimism', op: 'Optimism', 'op mainnet': 'Optimism',
  polygon: 'Polygon', matic: 'Polygon', 'polygon pos': 'Polygon',
  avalanche: 'Avalanche', avax: 'Avalanche', 'avalanche c-chain': 'Avalanche',
};

export const normalizeToken = (v: unknown): SwapToken | null =>
  typeof v === 'string' ? TOKEN_ALIASES[v.trim().toLowerCase()] ?? null : null;

export const normalizeChain = (v: unknown): BridgeChainName | null =>
  typeof v === 'string' ? CHAIN_ALIASES[v.trim().toLowerCase()] ?? null : null;

function cleanAmount(v: unknown, decimals: number): string | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/,/g, '') : '';
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${decimals}})?$`).test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 1_000_000_000 ? s : null;
}

export type Checked<T> = { ok: true; action: T } | { ok: false; reason: string };

export function validateSwapArgs(args: Record<string, unknown>): Checked<SwapAction> {
  const fromToken = normalizeToken(args.from_token);
  const toToken = normalizeToken(args.to_token);
  if (!fromToken || !toToken) return { ok: false, reason: 'unsupported_token' };
  if (fromToken === toToken) return { ok: false, reason: 'same_token' };

  const hasAmount = args.amount !== undefined && args.amount !== null && args.amount !== '';
  const hasPercent = args.percent !== undefined && args.percent !== null && args.percent !== '';
  if (hasAmount === hasPercent) return { ok: false, reason: 'need_amount_or_percent' };

  if (hasPercent) {
    const p = Number(args.percent);
    if (![25, 50, 75, 100].includes(p)) return { ok: false, reason: 'percent_must_be_25_50_75_or_100' };
    return { ok: true, action: { type: 'prepare_swap', fromToken, toToken, percent: p as 25 | 50 | 75 | 100 } };
  }
  const amount = cleanAmount(args.amount, SWAP_TOKENS[fromToken]);
  if (!amount) return { ok: false, reason: 'invalid_amount' };
  return { ok: true, action: { type: 'prepare_swap', fromToken, toToken, amount } };
}

export function validateBridgeArgs(args: Record<string, unknown>): Checked<BridgeAction> {
  const toChain = normalizeChain(args.to_chain);
  const fromChain = args.from_chain === undefined || args.from_chain === null || args.from_chain === '' ? 'Arc' : normalizeChain(args.from_chain);
  if (!toChain || !fromChain) return { ok: false, reason: 'unsupported_chain' };
  if (fromChain === toChain) return { ok: false, reason: 'same_chain' };
  if (args.token !== undefined && String(args.token).trim().toLowerCase() !== 'usdc') return { ok: false, reason: 'only_usdc_can_be_bridged' };
  const amount = cleanAmount(args.amount, 6);
  if (!amount) return { ok: false, reason: 'invalid_amount' };
  return { ok: true, action: { type: 'prepare_bridge', fromChain, toChain, amount } };
}

export interface CheckInAction { type: 'prepare_checkin' }
export interface ContactLookupAction { type: 'show_contact'; name: string }

/** The name of the contact whose wallet details the user wants to see. Never an address. */
export function validateContactLookupArgs(args: Record<string, unknown>): Checked<ContactLookupAction> {
  const raw = typeof args.name === 'string' ? args.name : '';
  const name = raw.replace(/[\u0000-\u001f\u007f<>`{}\[\]\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return { ok: false, reason: 'missing_contact_name' };
  if (/0x[a-fA-F0-9]{40}/.test(name)) return { ok: false, reason: 'address_not_allowed' };
  return { ok: true, action: { type: 'show_contact', name } };
}
