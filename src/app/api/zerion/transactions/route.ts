/**
 * GET /api/zerion/transactions?address=0x…&after=<cursor>
 *
 * Server-side proxy for Zerion's decoded wallet history on Arc Mainnet.
 * The API key (ZERION_API_KEY) never leaves the server. The response is
 * normalized so the Activity page does not depend on Zerion's schema.
 *
 * Returns 503 { error: 'not_configured' } when no key is set so the page can
 * fall back to its direct RPC reader.
 */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const ZERION = 'https://api.zerion.io/v1';
const CHAIN_ID = 'arc'; // Arc Mainnet in Zerion's chain list

// SettleXPoints contracts (v1 and v2), lowercase
const POINTS_CONTRACTS = new Set([
  '0xaf75c1b6edee3cf03ff1282145dd7878ecffb7b0', // arc-studio-allow-onchain-literal
  '0x11207436a901adfafd9387a724810070baaf2c72', // arc-studio-allow-onchain-literal
]);
// Circle CCTP TokenMessenger on Arc (bridge burns go through it)
const CCTP_TOKEN_MESSENGER = '0x28b5a0e9c621a5badaa536219b3a228c8168cf5d'; // arc-studio-allow-onchain-literal

type Kind = 'send' | 'receive' | 'swap' | 'bridge' | 'points' | 'approve' | 'other';

export interface ActivityItem {
  hash: string;
  kind: Kind;
  title: string;
  detail: string;
  amountLabel: string;
  amountDir: 'out' | 'in' | 'none';
  timestamp: number; // unix seconds
  failed: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Z = any;

function short(a?: string | null): string {
  if (!a) return '';
  return a.length > 10 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

function fmtQty(n: number): string {
  if (!isFinite(n)) return '0';
  const abs = Math.abs(n);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return Number(n.toFixed(dp)).toLocaleString('en-US', { maximumFractionDigits: dp });
}

function sym(t: Z): string {
  return t?.fungible_info?.symbol ?? 'token';
}

function amt(t: Z): string {
  return `${fmtQty(Number(t?.quantity?.float ?? 0))} ${sym(t)}`;
}

function normalize(d: Z): ActivityItem {
  const a = d.attributes ?? {};
  const transfers: Z[] = a.transfers ?? [];
  const outs = transfers.filter(t => t.direction === 'out');
  const ins = transfers.filter(t => t.direction === 'in');
  const sentTo = String(a.sent_to ?? '').toLowerCase();
  const op = String(a.operation_type ?? '');

  const base = {
    hash: String(a.hash ?? ''),
    timestamp: a.mined_at ? Math.floor(Date.parse(a.mined_at) / 1000) : 0,
    failed: a.status === 'failed',
  };

  if (POINTS_CONTRACTS.has(sentTo)) {
    const fee = outs[0];
    return {
      ...base,
      kind: 'points',
      title: 'Points',
      detail: fee ? 'Daily check-in' : 'Points task claim',
      amountLabel: fee ? `-${amt(fee)}` : '',
      amountDir: fee ? 'out' : 'none',
    };
  }

  if (op === 'approve') {
    const ap = (a.approvals ?? [])[0];
    return {
      ...base,
      kind: 'approve',
      title: 'Approval',
      detail: ap?.fungible_info?.symbol ? `${ap.fungible_info.symbol} spending approved` : 'Token approval',
      amountLabel: '',
      amountDir: 'none',
    };
  }

  if (op === 'trade' && outs.length && ins.length) {
    return {
      ...base,
      kind: 'swap',
      title: 'Swap',
      detail: `${sym(outs[0])} → ${sym(ins[0])}`,
      amountLabel: `${amt(outs[0])} → ${amt(ins[0])}`,
      amountDir: 'none',
    };
  }

  const toMessenger =
    sentTo === CCTP_TOKEN_MESSENGER || outs.some(t => String(t.recipient ?? '').toLowerCase() === CCTP_TOKEN_MESSENGER);
  if (toMessenger && outs.length) {
    return {
      ...base,
      kind: 'bridge',
      title: 'Bridge',
      detail: 'USDC sent cross-chain via CCTP',
      amountLabel: `-${amt(outs[0])}`,
      amountDir: 'out',
    };
  }

  if (op === 'send' || (outs.length && !ins.length)) {
    const t = outs[0];
    return {
      ...base,
      kind: 'send',
      title: 'Sent',
      detail: t ? `To ${short(t.recipient)}` : 'Transfer',
      amountLabel: t ? `-${amt(t)}` : '',
      amountDir: t ? 'out' : 'none',
    };
  }

  if (op === 'receive' || (ins.length && !outs.length)) {
    const t = ins[0];
    return {
      ...base,
      kind: 'receive',
      title: 'Received',
      detail: t ? `From ${short(t.sender)}` : 'Transfer',
      amountLabel: t ? `+${amt(t)}` : '',
      amountDir: t ? 'in' : 'none',
    };
  }

  const pretty = op ? op.charAt(0).toUpperCase() + op.slice(1) : 'Transaction';
  return { ...base, kind: 'other', title: pretty, detail: short(a.sent_to) ? `With ${short(a.sent_to)}` : '', amountLabel: '', amountDir: 'none' };
}

// Tiny in-memory cache (per server instance) to stay well inside rate limits
const cache = new Map<string, { t: number; body: unknown }>();
const TTL_MS = 30_000;

export async function GET(req: NextRequest) {
  const key = process.env.ZERION_API_KEY;
  if (!key) return NextResponse.json({ error: 'not_configured' }, { status: 503 });

  const address = (req.nextUrl.searchParams.get('address') ?? '').trim();
  const after = req.nextUrl.searchParams.get('after') ?? '';
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return NextResponse.json({ error: 'invalid_address' }, { status: 400 });
  }
  if (after && !/^[A-Za-z0-9_\-=%.]{1,128}$/.test(after)) {
    return NextResponse.json({ error: 'invalid_cursor' }, { status: 400 });
  }

  const cacheKey = `${address.toLowerCase()}|${after}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.t < TTL_MS) return NextResponse.json(hit.body);

  const qs = new URLSearchParams({
    currency: 'usd',
    'filter[chain_ids]': CHAIN_ID,
    'filter[trash]': 'only_non_trash',
    'page[size]': '50',
  });
  if (after) qs.set('page[after]', after);

  try {
    const res = await fetch(`${ZERION}/wallets/${address}/transactions/?${qs.toString()}`, {
      headers: { Authorization: `Basic ${btoa(`${key}:`)}`, accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.status === 429) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    }
    if (!res.ok) {
      // Never forward Zerion's body: keep upstream details out of the browser
      return NextResponse.json({ error: 'upstream_error', status: res.status }, { status: 502 });
    }
    const json = (await res.json()) as { data?: Z[]; links?: { next?: string } };
    const items = (json.data ?? []).map(normalize).filter(i => i.hash);
    let next: string | null = null;
    if (json.links?.next) {
      try { next = new URL(json.links.next).searchParams.get('page[after]'); } catch { next = null; }
    }
    const body = { items, next, source: 'zerion' as const };
    if (cache.size > 200) cache.clear();
    cache.set(cacheKey, { t: Date.now(), body });
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ error: 'network_error' }, { status: 502 });
  }
}
