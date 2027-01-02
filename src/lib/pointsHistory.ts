/**
 * Points history for one wallet, rebuilt from the blockchain.
 *
 * The points contract emits an event for every award, but Arc's public node only lets us read
 * about 5,000 blocks at a time, so scanning all history by event isn't practical. Instead we take
 * the wallet's own transactions to the points contract (from Zerion), then read each transaction's
 * receipt from Arc and decode the exact points from the contract's events.
 *
 * Whatever the wallet didn't send itself (for example the X task, approved by the team, or a bonus
 * credited when a friend joins) can't be listed per transaction, so it is shown as one honest
 * "other rewards" line that makes the history add up to the on-chain total.
 */
import { createPublicClient, http, keccak256, toBytes, parseAbi, parseEventLogs, type Hex } from 'viem';
import { POINTS_CONTRACTS } from '@/lib/ledger/verify';
import { supabaseAdmin } from '@/lib/supabase';

const RPC = 'https://rpc.mainnet.arc.io'; // Arc Mainnet public RPC
const POINTS = POINTS_CONTRACTS[POINTS_CONTRACTS.length - 1] as Hex; // the live contract
const lc = (s: string) => s.toLowerCase();

const EVENTS = parseAbi([
  'event CheckedIn(address indexed user, uint256 day, uint256 points, uint256 streak, uint256 totalPoints, uint256 timestamp)',
  'event GrandPrizeClaimed(address indexed user, uint256 bonusPoints, uint256 streak)',
  'event TaskClaimed(address indexed user, bytes32 indexed taskId, uint256 points, uint256 totalPoints)',
  'event ReferralClaimed(address indexed referrer, address indexed referee, uint256 referrerPoints, uint256 refereePoints)',
]);

const TASK_NAMES: Record<string, string> = {
  [keccak256(toBytes('TASK_SWAP'))]: 'Swap task',
  [keccak256(toBytes('TASK_SEND'))]: 'Send task',
  [keccak256(toBytes('TASK_CONTACT'))]: 'Add a contact',
  [keccak256(toBytes('TASK_TWITTER'))]: 'Engage on X',
};

export type PointsEntryKind = 'checkin' | 'task' | 'referral';
export interface PointsEntry {
  id: string;
  txHash: string;
  time: number; // ms
  kind: PointsEntryKind;
  title: string;
  detail: string;
  points: number;
}
export interface PointsHistory {
  wallet: string;
  entries: PointsEntry[];
  /** The wallet's total on-chain right now. */
  total: number;
  /** Points explained by the listed entries. */
  accounted: number;
  /** Points that can't be tied to one of the wallet's own transactions (X task, friends joining, older activity). */
  other: number;
  counts: { checkin: number; task: number; referral: number };
  /** Transactions we could not read this time (try Refresh). */
  incomplete: number;
  generatedAt: number;
}

const client = createPublicClient({ transport: http(RPC, { retryCount: 2, retryDelay: 400 }) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A transaction never changes, so once decoded we keep it. */
const decodedCache = new Map<string, PointsEntry[]>();

async function readReceipt(hash: string) {
  for (let i = 0; i < 4; i++) {
    try { return await client.getTransactionReceipt({ hash: hash as Hex }); } catch { await sleep(500 * (i + 1)); }
  }
  return null;
}

/** Run `fn` over `items` a few at a time so the public node isn't flooded. */
async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** The wallet's transaction hashes to the points contract, newest first, from Zerion. */
async function pointsTransactions(wallet: string): Promise<{ hash: string; minedAt: number }[]> {
  const key = process.env.ZERION_API_KEY;
  if (!key) throw new Error('history_unavailable');
  const auth = `Basic ${Buffer.from(key + ':').toString('base64')}`;
  const out: { hash: string; minedAt: number }[] = [];
  let url: string | null = `https://api.zerion.io/v1/wallets/${wallet}/transactions/?filter[chain_ids]=arc&page[size]=100`;
  for (let page = 0; url && page < 8; page++) {
    const res: Response = await fetch(url, { headers: { Authorization: auth, accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) { if (page === 0) throw new Error('history_unavailable'); break; }
    const j: { data?: { attributes?: { hash?: string; sent_to?: string; status?: string; mined_at?: string } }[]; links?: { next?: string } } = await res.json();
    for (const d of j.data ?? []) {
      const a = d.attributes;
      if (a?.hash && a.sent_to && lc(a.sent_to) === lc(POINTS) && a.status !== 'failed') {
        out.push({ hash: lc(a.hash), minedAt: Date.parse(a.mined_at ?? '') || 0 });
      }
    }
    url = j.links?.next ?? null;
  }
  return out;
}

async function onChainTotal(wallet: string): Promise<number> {
  // getUserRecord(address): the first returned word is totalPoints
  const data = ('0x67e2efc6' + lc(wallet).slice(2).padStart(64, '0')) as Hex;
  const r = await client.call({ to: POINTS, data });
  return Number(BigInt(('0x' + (r.data ?? '0x').slice(2, 66)) as Hex));
}

export function decodeReceiptEntries(
  wallet: string, hash: string, minedAt: number,
  logs: { address: string; topics: readonly Hex[]; data: Hex; logIndex?: number | null }[],
): PointsEntry[] {
  const mine = logs.filter((l) => lc(l.address) === lc(POINTS));
  const parsed = parseEventLogs({ abi: EVENTS, logs: mine as never, strict: false });
  const entries: PointsEntry[] = [];
  const grand = parsed.find((p) => p.eventName === 'GrandPrizeClaimed' && lc(String((p.args as { user: string }).user)) === lc(wallet));
  for (const p of parsed) {
    const idx = String(p.logIndex ?? entries.length);
    if (p.eventName === 'CheckedIn') {
      const a = p.args as { user: string; day: bigint; points: bigint; streak: bigint };
      if (lc(a.user) !== lc(wallet)) continue;
      const bonus = grand ? Number((grand.args as { bonusPoints: bigint }).bonusPoints) : 0;
      entries.push({
        id: `${hash}#${idx}`, txHash: hash, time: minedAt, kind: 'checkin', title: 'Daily check-in',
        detail: `Day ${a.day} of 7, ${a.streak}-day streak${bonus ? `, includes the ${bonus}-point 30-day bonus` : ''}`,
        points: Number(a.points),
      });
    } else if (p.eventName === 'TaskClaimed') {
      const a = p.args as { user: string; taskId: string; points: bigint };
      if (lc(a.user) !== lc(wallet)) continue;
      entries.push({
        id: `${hash}#${idx}`, txHash: hash, time: minedAt, kind: 'task',
        title: TASK_NAMES[a.taskId] ?? 'Task reward', detail: 'Daily task claimed', points: Number(a.points),
      });
    } else if (p.eventName === 'ReferralClaimed') {
      const a = p.args as { referrer: string; referee: string; refereePoints: bigint };
      if (lc(a.referee) !== lc(wallet)) continue;
      entries.push({
        id: `${hash}#${idx}`, txHash: hash, time: minedAt, kind: 'referral', title: 'Joined with a friend\'s link',
        detail: 'Welcome bonus', points: Number(a.refereePoints),
      });
    }
  }
  return entries;
}


/** Where decoded entries are remembered between requests. */
export interface HistoryStore {
  load(wallet: string): Promise<{ hash: string; entries: PointsEntry[] }[]>;
  save(wallet: string, hash: string, minedAt: number, entries: PointsEntry[]): Promise<void>;
}

const memoryRows = new Map<string, Map<string, PointsEntry[]>>();
export const memoryStore: HistoryStore = {
  async load(wallet) { return [...(memoryRows.get(wallet) ?? new Map()).entries()].map(([hash, entries]) => ({ hash, entries })); },
  async save(wallet, hash, _t, entries) { if (!memoryRows.has(wallet)) memoryRows.set(wallet, new Map()); memoryRows.get(wallet)!.set(hash, entries); },
};

/** Remembered in the database so history loads fast and fills in over time. */
export const dbStore: HistoryStore = {
  async load(wallet) {
    const { data, error } = await supabaseAdmin.from('points_history')
      .select('tx_hash, log_index, kind, title, detail, points, block_time').eq('wallet', wallet).limit(5000);
    if (error) throw new Error(error.message);
    const by = new Map<string, PointsEntry[]>();
    for (const r of data ?? []) {
      const list = by.get(r.tx_hash) ?? [];
      if (r.kind !== 'none') {
        list.push({ id: `${r.tx_hash}#${r.log_index}`, txHash: r.tx_hash, time: Date.parse(r.block_time), kind: r.kind, title: r.title, detail: r.detail, points: r.points });
      }
      by.set(r.tx_hash, list);
    }
    return [...by.entries()].map(([hash, entries]) => ({ hash, entries }));
  },
  async save(wallet, hash, minedAt, entries) {
    const time = new Date(minedAt || Date.now()).toISOString();
    const rows = entries.length
      ? entries.map((e) => ({ tx_hash: hash, log_index: Number(e.id.split('#')[1] ?? 0), wallet, kind: e.kind, title: e.title, detail: e.detail, points: e.points, block_time: time }))
      : [{ tx_hash: hash, log_index: 0, wallet, kind: 'none', title: '-', detail: '-', points: 0, block_time: time }]; // remember: nothing to list here
    const { error } = await supabaseAdmin.from('points_history').upsert(rows, { onConflict: 'tx_hash,log_index', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  },
};

const cache = new Map<string, { at: number; data: PointsHistory }>();
const MAX_NEW_PER_LOAD = 12; // keep each request quick; the rest is read on the next refresh

export async function loadPointsHistory(walletIn: string, force = false, store: HistoryStore = dbStore): Promise<PointsHistory> {
  const wallet = lc(walletIn);
  const hit = cache.get(wallet);
  if (!force && hit && Date.now() - hit.at < 20_000) return hit.data;

  const [txs, total] = await Promise.all([pointsTransactions(wallet), onChainTotal(wallet)]);
  const unique = [...new Map(txs.map((t) => [t.hash, t])).values()].slice(0, 400);

  let active = store;
  let known: { hash: string; entries: PointsEntry[] }[] = [];
  try { known = await active.load(wallet); }
  catch { active = memoryStore; known = await memoryStore.load(wallet); } // table not created yet: still works, just slower
  const have = new Map(known.map((k) => [k.hash, k.entries]));

  // Read a few new transactions per request (newest first), a couple at a time.
  const missing = unique.filter((t) => !have.has(t.hash));
  const batch = missing.slice(0, MAX_NEW_PER_LOAD);
  await pool(batch, 2, async (t) => {
    const r = await readReceipt(t.hash);
    if (!r) return;
    const decoded = r.status === 'success' ? decodeReceiptEntries(wallet, t.hash, t.minedAt, r.logs as never) : [];
    have.set(t.hash, decoded);
    try { await active.save(wallet, t.hash, t.minedAt, decoded); } catch { /* keep going; it will be read again next time */ }
  });
  const incomplete = unique.filter((t) => !have.has(t.hash)).length;

  const entries = unique.flatMap((t) => have.get(t.hash) ?? []).sort((a, b) => b.time - a.time);
  const accounted = entries.reduce((s, e) => s + e.points, 0);
  const counts = {
    checkin: entries.filter((e) => e.kind === 'checkin').length,
    task: entries.filter((e) => e.kind === 'task').length,
    referral: entries.filter((e) => e.kind === 'referral').length,
  };
  const data: PointsHistory = { wallet, entries, total, accounted, other: Math.max(0, total - accounted), counts, incomplete, generatedAt: Date.now() };
  if (incomplete === 0) cache.set(wallet, { at: Date.now(), data });
  return data;
}
