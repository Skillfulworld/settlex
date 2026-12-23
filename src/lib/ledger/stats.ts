/**
 * Aggregates the verified ledger into the public SettleX stats.
 * Pure functions (no I/O) except `loadLedgerRows`, so the maths is easy to test and audit.
 */
import { supabaseAdmin } from '@/lib/supabase';
import { feeWallet, POINTS_CONTRACTS, ARC_CHAIN_ID } from '@/lib/ledger/verify';
import { ATTRIBUTION_CODE } from '@/lib/attribution';

export type LedgerKind = 'send' | 'swap' | 'bridge' | 'checkin' | 'task';
export const KINDS: LedgerKind[] = ['send', 'swap', 'bridge', 'checkin', 'task'];

export interface LedgerRecord {
  tx_hash: string; wallet: string; kind: LedgerKind; route: string | null;
  token_in: string | null; amount_in: string | number | null;
  token_out: string | null; amount_out: string | number | null;
  volume_usd: string | number | null;
  fee_token: string | null; fee_amount: string | number | null;
  tagged: boolean; block_number: number | string; block_time: string;
}

export interface PublicStats {
  generatedAt: string;
  scope: { includesTeamWallets: boolean; excludedWallets: number };
  totals: { transactions: number; uniqueWallets: number; volumeUsd: number; feesUsdc: number };
  byKind: Record<LedgerKind, { transactions: number; volumeUsd: number }>;
  daily: { date: string; transactions: number; volumeUsd: number }[];
  taggedShare: number;
  range: { first: string | null; last: string | null };
  verify: {
    network: { name: string; chainId: number };
    explorer: string;
    feeWallet: string | null;
    pointsContracts: string[];
    attributionCode: string;
  };
}

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v)) || 0;
const round = (n: number, dp = 6) => Math.round(n * 10 ** dp) / 10 ** dp;

/**
 * SettleX's own wallets, left out of the public numbers ONLY when STATS_EXCLUDE_TEAM=true.
 * By default nothing is excluded: every verified transaction counts.
 */
export function teamWallets(): string[] {
  if (process.env.STATS_EXCLUDE_TEAM !== 'true') return [];
  const extra = (process.env.STATS_EXCLUDED_WALLETS ?? '')
    .split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^0x[a-f0-9]{40}$/.test(s));
  const fee = feeWallet();
  return [...new Set([...(fee ? [fee] : []), ...extra])];
}

export function computeStats(rows: LedgerRecord[], opts: { excluded: string[]; includeTeam: boolean; now?: Date; days?: number }): PublicStats {
  const now = opts.now ?? new Date();
  const days = opts.days ?? 30;
  const excluded = new Set(opts.excluded.map((w) => w.toLowerCase()));
  const used = opts.includeTeam ? rows : rows.filter((r) => !excluded.has(r.wallet.toLowerCase()));

  const byKind = Object.fromEntries(KINDS.map((k) => [k, { transactions: 0, volumeUsd: 0 }])) as PublicStats['byKind'];
  const wallets = new Set<string>();
  let volume = 0, fees = 0, tagged = 0;
  const perDay = new Map<string, { transactions: number; volumeUsd: number }>();
  let first: string | null = null, last: string | null = null;

  for (const r of used) {
    const v = num(r.volume_usd);
    byKind[r.kind].transactions += 1;
    byKind[r.kind].volumeUsd += v;
    wallets.add(r.wallet.toLowerCase());
    volume += v;
    if (r.fee_token === 'USDC') fees += num(r.fee_amount);
    if (r.tagged) tagged += 1;
    const day = new Date(r.block_time).toISOString().slice(0, 10);
    const d = perDay.get(day) ?? { transactions: 0, volumeUsd: 0 };
    d.transactions += 1; d.volumeUsd += v; perDay.set(day, d);
    if (!first || r.block_time < first) first = r.block_time;
    if (!last || r.block_time > last) last = r.block_time;
  }
  for (const k of KINDS) byKind[k].volumeUsd = round(byKind[k].volumeUsd);

  const daily: PublicStats['daily'] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10);
    const d = perDay.get(date);
    daily.push({ date, transactions: d?.transactions ?? 0, volumeUsd: round(d?.volumeUsd ?? 0) });
  }

  return {
    generatedAt: now.toISOString(),
    scope: { includesTeamWallets: opts.includeTeam, excludedWallets: opts.includeTeam ? 0 : excluded.size },
    totals: { transactions: used.length, uniqueWallets: wallets.size, volumeUsd: round(volume), feesUsdc: round(fees) },
    byKind,
    daily,
    taggedShare: used.length ? round(tagged / used.length, 4) : 0,
    range: { first, last },
    verify: {
      network: { name: 'Arc Mainnet', chainId: ARC_CHAIN_ID },
      explorer: 'https://explorer.arc.io',
      feeWallet: feeWallet(),
      pointsContracts: POINTS_CONTRACTS,
      attributionCode: ATTRIBUTION_CODE,
    },
  };
}

/** Reads the whole ledger (paged, since the API returns at most 1,000 rows per request). */
export async function loadLedgerRows(): Promise<LedgerRecord[] | null> {
  const out: LedgerRecord[] = [];
  const page = 1000;
  for (let from = 0; from < 200_000; from += page) {
    const { data, error } = await supabaseAdmin
      .from('activity_ledger')
      .select('tx_hash,wallet,kind,route,token_in,amount_in,token_out,amount_out,volume_usd,fee_token,fee_amount,tagged,block_number,block_time')
      .order('block_time', { ascending: false })
      .range(from, from + page - 1);
    if (error) return null;
    out.push(...((data ?? []) as LedgerRecord[]));
    if (!data || data.length < page) break;
  }
  return out;
}

/** CSV of every verified transaction (no wallet addresses; the hash is enough to look anything up). */
export function toCsv(rows: LedgerRecord[]): string {
  const head = ['tx_hash', 'block_number', 'block_time', 'kind', 'route', 'token_in', 'amount_in', 'token_out', 'amount_out', 'volume_usd', 'fee_token', 'fee_amount', 'settlex_tag', 'explorer_url'];
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map((r) => [
    r.tx_hash, r.block_number, r.block_time, r.kind, r.route, r.token_in, r.amount_in, r.token_out, r.amount_out,
    r.volume_usd, r.fee_token, r.fee_amount, r.tagged ? 'yes' : 'no', `https://explorer.arc.io/tx/${r.tx_hash}`,
  ].map(esc).join(','));
  return [head.join(','), ...lines].join('\n') + '\n';
}
