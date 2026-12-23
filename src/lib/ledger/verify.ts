/**
 * Server-side verification of SettleX activity.
 *
 * The browser only reports a transaction hash. Everything that ends up in the
 * ledger is re-read from Arc here: the transaction must have succeeded, been sent
 * by the signed-in wallet, and match a known SettleX action (points contract,
 * swap router, token transfer, CCTP bridge). Amounts come from the on-chain
 * Transfer logs, never from the browser.
 */
import { createPublicClient, http, parseEventLogs, formatUnits, type Hex } from 'viem';
import { hasAttribution } from '@/lib/attribution';
import { PEACH_ROUTER_V2 } from '@/lib/peach';

const RPC_URL = 'https://rpc.mainnet.arc.io'; // Arc Mainnet public RPC
export const ARC_CHAIN_ID = 5042;

const lc = (a: string) => a.toLowerCase();

// Arc Mainnet addresses. Same values the app already uses.
export const USDC = lc('0x3600000000000000000000000000000000000000'); // arc-studio-allow-onchain-literal
const EURC = lc('0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1'); // arc-studio-allow-onchain-literal
const CIRBTC = lc('0x171a4217b86a807a64eb94757db6849fb4bdbaa0'); // arc-studio-allow-onchain-literal
export const TOKEN_INFO: Record<string, { symbol: string; decimals: number }> = {
  [USDC]: { symbol: 'USDC', decimals: 6 },
  [EURC]: { symbol: 'EURC', decimals: 6 },
  [CIRBTC]: { symbol: 'cirBTC', decimals: 8 },
};
/** SettleXPoints: v1 (first deployment) and v2 (live). */
export const POINTS_CONTRACTS = [
  lc('0xaf75c1b6EDeE3Cf03FF1282145dD7878EcFfB7B0'), // arc-studio-allow-onchain-literal
  lc('0x11207436A901ADFaFD9387A724810070baAF2C72'), // arc-studio-allow-onchain-literal
];
const UNISWAP_ROUTER = lc('0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77'); // arc-studio-allow-onchain-literal
const PEACH_ROUTER = lc(PEACH_ROUTER_V2);
const CCTP_TOKEN_MESSENGER = lc('0x28b5a0e9c621a5badaa536219b3a228c8168cf5d'); // arc-studio-allow-onchain-literal
const APPROVE_SELECTOR = '0x095ea7b3';
const ZERO = '0x0000000000000000000000000000000000000000';

export function feeWallet(): string | null {
  const w = process.env.NEXT_PUBLIC_SWAP_FEE_RECIPIENT;
  return w && /^0x[a-fA-F0-9]{40}$/.test(w) ? lc(w) : null;
}

const TRANSFER_ABI = [{
  type: 'event', name: 'Transfer',
  inputs: [
    { indexed: true, name: 'from', type: 'address' },
    { indexed: true, name: 'to', type: 'address' },
    { indexed: false, name: 'value', type: 'uint256' },
  ],
}] as const;
const CHECKED_IN_ABI = [{
  type: 'event', name: 'CheckedIn',
  inputs: [
    { indexed: true, name: 'user', type: 'address' },
    { indexed: false, name: 'day', type: 'uint256' },
    { indexed: false, name: 'points', type: 'uint256' },
    { indexed: false, name: 'streak', type: 'uint256' },
    { indexed: false, name: 'totalPoints', type: 'uint256' },
    { indexed: false, name: 'timestamp', type: 'uint256' },
  ],
}] as const;

export type LedgerKind = 'send' | 'swap' | 'bridge' | 'checkin' | 'task';

export interface LedgerRow {
  tx_hash: string;
  chain_id: number;
  wallet: string;
  kind: LedgerKind;
  route: string | null;
  token_in: string | null;
  amount_in: string | null;
  token_out: string | null;
  amount_out: string | null;
  volume_usd: string | null;
  fee_token: string | null;
  fee_amount: string | null;
  counterparty: string | null;
  tagged: boolean;
  block_number: number;
  block_time: string;
}

export type VerifyReason = 'pending' | 'failed' | 'wrong_sender' | 'approval' | 'unsupported' | 'not_found';
export type VerifyResult = { ok: true; row: LedgerRow } | { ok: false; reason: VerifyReason };

async function retry<T>(fn: () => Promise<T>, attempts = 4, delayMs = 500): Promise<T | null> {
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch { if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs)); }
  }
  return null;
}

function client() {
  return createPublicClient({ transport: http(RPC_URL) });
}

/** Trim to a plain decimal string without trailing zeros. */
function dec(raw: bigint, decimals: number): string {
  const s = formatUnits(raw, decimals);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/**
 * Reads one transaction from Arc and turns it into a ledger row.
 * `expectedWallet` (the signed-in wallet) must match the transaction sender; pass null only for server-side backfills.
 */
export async function verifyTransaction(txHash: string, expectedWallet: string | null): Promise<VerifyResult> {
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) return { ok: false, reason: 'not_found' };
  const hash = txHash as Hex;
  const pc = client();

  // The public RPC load-balances across nodes and occasionally answers "not found" for a
  // transaction that exists, so retry briefly. The receipt is required; the transaction body is best-effort.
  const receipt = await retry(() => pc.getTransactionReceipt({ hash }));
  if (!receipt) return { ok: false, reason: 'pending' };
  if (receipt.status !== 'success') return { ok: false, reason: 'failed' };
  const tx = await retry(() => pc.getTransaction({ hash }), 2);

  const from = lc(receipt.from);
  if (expectedWallet && from !== lc(expectedWallet)) return { ok: false, reason: 'wrong_sender' };
  const to = receipt.to ? lc(receipt.to) : '';
  const input = tx?.input ?? null;
  const fee = feeWallet();

  // ERC-20 transfers among the tokens SettleX deals with
  const transfers = parseEventLogs({ abi: TRANSFER_ABI, logs: receipt.logs, eventName: 'Transfer', strict: false })
    .filter((l) => TOKEN_INFO[lc(l.address)] && l.args.from && l.args.to && l.args.value !== undefined)
    .map((l) => ({ token: lc(l.address), from: lc(l.args.from as string), to: lc(l.args.to as string), value: l.args.value as bigint }));

  const block = await retry(() => pc.getBlock({ blockNumber: receipt.blockNumber }));
  if (!block) return { ok: false, reason: 'pending' };
  const base = {
    tx_hash: lc(hash),
    chain_id: ARC_CHAIN_ID,
    wallet: from,
    tagged: input ? hasAttribution(input) : false,
    block_number: Number(receipt.blockNumber),
    block_time: new Date(Number(block.timestamp) * 1000).toISOString(),
    route: null as string | null,
    token_in: null as string | null, amount_in: null as string | null,
    token_out: null as string | null, amount_out: null as string | null,
    volume_usd: null as string | null,
    fee_token: null as string | null, fee_amount: null as string | null,
    counterparty: null as string | null,
  };
  const sumBy = (pred: (t: (typeof transfers)[number]) => boolean) => {
    const m = new Map<string, bigint>();
    for (const t of transfers) if (pred(t)) m.set(t.token, (m.get(t.token) ?? BigInt(0)) + t.value);
    return m;
  };
  const top = (m: Map<string, bigint>) => [...m.entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))[0];
  const feeSent = (token?: string) => {
    if (!fee) return null;
    const m = sumBy((t) => t.to === fee && t.from !== fee && (!token || t.token === token));
    return top(m) ?? null;
  };

  // ── SettleXPoints: check-in or task claim ─────────────────────────────────
  if (POINTS_CONTRACTS.includes(to)) {
    const checked = parseEventLogs({ abi: CHECKED_IN_ABI, logs: receipt.logs, eventName: 'CheckedIn', strict: false })
      .filter((l) => POINTS_CONTRACTS.includes(lc(l.address)));
    const f = feeSent(USDC);
    return {
      ok: true,
      row: {
        ...base,
        kind: checked.length ? 'checkin' : 'task',
        route: 'settlex-points',
        fee_token: f ? 'USDC' : null,
        fee_amount: f ? dec(f[1], 6) : null,
        counterparty: to,
      },
    };
  }

  // ── Swap routers (Uniswap V3 / Peach) ─────────────────────────────────────
  if (to === UNISWAP_ROUTER || to === PEACH_ROUTER) {
    const outs = sumBy((t) => t.from === from && t.to !== fee);
    const ins = sumBy((t) => t.to === from);
    const tIn = top(outs), tOut = top(ins);
    if (!tIn || !tOut || tIn[0] === tOut[0]) return { ok: false, reason: 'unsupported' };
    const f = feeSent(tOut[0]);
    const inInfo = TOKEN_INFO[tIn[0]], outInfo = TOKEN_INFO[tOut[0]];
    const grossOut = tOut[1] + (f ? f[1] : BigInt(0));
    let volume: string | null = null;
    if (tIn[0] === USDC) volume = dec(tIn[1], 6);
    else if (tOut[0] === USDC) volume = dec(grossOut, 6);
    return {
      ok: true,
      row: {
        ...base,
        kind: 'swap',
        route: to === PEACH_ROUTER ? 'peach' : 'uniswap-v3',
        token_in: inInfo.symbol, amount_in: dec(tIn[1], inInfo.decimals),
        token_out: outInfo.symbol, amount_out: dec(tOut[1], outInfo.decimals),
        volume_usd: volume,
        fee_token: f ? outInfo.symbol : null, fee_amount: f ? dec(f[1], outInfo.decimals) : null,
      },
    };
  }

  // ── CCTP bridge (Arc as the source chain) ─────────────────────────────────
  // Recognized by Circle's TokenMessenger emitting an event in the transaction. The bridged amount is
  // what was burned (a USDC transfer to the zero address); the fee SettleX keeps lands in the fee wallet.
  if (receipt.logs.some((l) => lc(l.address) === CCTP_TOKEN_MESSENGER)) {
    const burned = top(sumBy((t) => t.token === USDC && t.to === ZERO));
    if (!burned) return { ok: false, reason: 'unsupported' };
    const f = feeSent(USDC);
    return {
      ok: true,
      row: {
        ...base,
        kind: 'bridge',
        route: 'circle-cctp',
        token_in: 'USDC', amount_in: dec(burned[1], 6),
        volume_usd: dec(burned[1], 6),
        fee_token: f ? 'USDC' : null, fee_amount: f ? dec(f[1], 6) : null,
      },
    };
  }

  // ── Plain token send (tx goes straight to the token contract) ─────────────
  if (TOKEN_INFO[to]) {
    if (input && input.toLowerCase().startsWith(APPROVE_SELECTOR)) return { ok: false, reason: 'approval' };
    const sent = transfers.filter((t) => t.token === to && t.from === from && t.to !== from);
    if (sent.length !== 1) return { ok: false, reason: 'unsupported' };
    const s = sent[0];
    const info = TOKEN_INFO[to];
    return {
      ok: true,
      row: {
        ...base,
        kind: 'send',
        route: 'direct-transfer',
        token_in: info.symbol, amount_in: dec(s.value, info.decimals),
        volume_usd: to === USDC ? dec(s.value, 6) : null,
        counterparty: s.to,
      },
    };
  }

  return { ok: false, reason: 'unsupported' };
}
