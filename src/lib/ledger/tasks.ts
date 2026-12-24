/**
 * Daily task progress, from two sources that can't be faked from the browser:
 *  - the verified ledger (every swap/send SettleX re-read from Arc), and
 *  - the points contract itself (how many claims were already made today).
 * A task can be claimed once per qualifying action, up to its daily limit.
 */
import { createPublicClient, http, keccak256, toBytes, parseAbi, type Hex } from 'viem';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyTransaction, POINTS_CONTRACTS } from '@/lib/ledger/verify';

const ARC_RPC = 'https://rpc.mainnet.arc.io'; // arc-studio-allow-onchain-literal
const POINTS = POINTS_CONTRACTS[POINTS_CONTRACTS.length - 1] as Hex; // the live contract

export const TASK_LIMITS = { TASK_CONTACT: 1, TASK_SWAP: 3, TASK_SEND: 2 } as const;
export type TaskKey = keyof typeof TASK_LIMITS;
export const TASK_KEYS = Object.keys(TASK_LIMITS) as TaskKey[];

const abi = parseAbi([
  'function getTaskClaimsToday(address user, bytes32 taskId) view returns (uint256)',
  'function getTaskNonce(address user) view returns (uint256)',
]);
const client = createPublicClient({ transport: http(ARC_RPC) });
export const taskHash = (k: TaskKey): Hex => keccak256(toBytes(k));

/** The public node is load-balanced and occasionally flaky: try a few times. */
async function retry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 350 * (i + 1))); }
  }
  throw last;
}

/** Start of the current UTC day: the contract counts claims per UTC day. */
export function utcDayStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export async function claimsToday(wallet: string): Promise<Record<TaskKey, number>> {
  const out = {} as Record<TaskKey, number>;
  await Promise.all(TASK_KEYS.map(async (k) => {
    const n = await retry(() => client.readContract({ address: POINTS, abi, functionName: 'getTaskClaimsToday', args: [wallet as Hex, taskHash(k)] }));
    out[k] = Number(n);
  }));
  return out;
}

export async function taskNonce(wallet: string): Promise<bigint> {
  return retry(() => client.readContract({ address: POINTS, abi, functionName: 'getTaskNonce', args: [wallet as Hex] }));
}

/** Verified swaps and USDC sends this wallet made today (UTC). */
export async function progressToday(wallet: string): Promise<{ swaps: number; sends: number }> {
  const { data, error } = await supabaseAdmin
    .from('activity_ledger')
    .select('kind, token_in, counterparty')
    .eq('wallet', wallet.toLowerCase())
    .in('kind', ['swap', 'send'])
    .gte('block_time', utcDayStart());
  if (error) throw new Error('ledger_unavailable');
  const rows = data ?? [];
  return {
    swaps: rows.filter((r) => r.kind === 'swap').length,
    sends: rows.filter((r) => r.kind === 'send' && r.token_in === 'USDC' && r.counterparty?.toLowerCase() !== wallet.toLowerCase()).length,
  };
}

/** How many claims are available right now for a task. */
export function readyCount(task: TaskKey, progress: { swaps: number; sends: number }, claims: Record<TaskKey, number>): number {
  const done = task === 'TASK_SWAP' ? progress.swaps : task === 'TASK_SEND' ? progress.sends : 0;
  if (task === 'TASK_CONTACT') return 0; // contact saving is tracked in the browser
  return Math.max(0, Math.min(done, TASK_LIMITS[task]) - claims[task]);
}

// ── Finding actions the browser never reported (tab closed right after a swap, etc.) ──
const lastDiscover = new Map<string, number>();

export async function discoverToday(wallet: string): Promise<void> {
  const key = process.env.ZERION_API_KEY;
  if (!key) return;
  const now = Date.now();
  if (now - (lastDiscover.get(wallet) ?? 0) < 20_000) return; // at most once per 20s per wallet
  lastDiscover.set(wallet, now);

  const url = `https://api.zerion.io/v1/wallets/${wallet}/transactions/?filter[chain_ids]=arc&filter[operation_types]=trade,send&page[size]=30`;
  const res = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(key + ':').toString('base64')}`, accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!res.ok) return;
  const j = await res.json();
  const since = Date.parse(utcDayStart());
  const hashes: string[] = (j?.data ?? [])
    .filter((d: { attributes?: { hash?: string; mined_at?: string; status?: string } }) =>
      d.attributes?.hash && d.attributes.status !== 'failed' && Date.parse(d.attributes.mined_at ?? '') >= since)
    .map((d: { attributes: { hash: string } }) => d.attributes.hash.toLowerCase());
  if (!hashes.length) return;

  const { data: known } = await supabaseAdmin.from('activity_ledger').select('tx_hash').in('tx_hash', hashes);
  const have = new Set((known ?? []).map((r) => r.tx_hash));
  for (const h of hashes.filter((x) => !have.has(x)).slice(0, 8)) {
    const v = await verifyTransaction(h, wallet).catch(() => null);
    if (v?.ok) await supabaseAdmin.from('activity_ledger').upsert({ ...v.row, source: 'app' }, { onConflict: 'tx_hash', ignoreDuplicates: true });
  }
}
