/**
 * POST /api/ledger/report  { txHash }
 *
 * The browser reports a transaction hash it just sent. The server does not trust anything
 * else: it re-reads the transaction from Arc, checks it succeeded and was sent by the
 * signed-in wallet, works out what it was and the real amounts, and stores that.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyTransaction } from '@/lib/ledger/verify';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

// Small per-wallet limiter so a client can't spam the chain reader (resets per server instance).
const hits = new Map<string, { n: number; t: number }>();
function limited(wallet: string): boolean {
  const now = Date.now();
  const h = hits.get(wallet);
  if (!h || now - h.t > 60_000) { hits.set(wallet, { n: 1, t: now }); return false; }
  h.n += 1;
  return h.n > 30;
}

export async function POST(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  if (limited(wallet)) return NextResponse.json({ error: 'Too many reports' }, { status: 429 });

  const body = await req.json().catch(() => null);
  const txHash = typeof body?.txHash === 'string' ? body.txHash.trim().toLowerCase() : '';
  if (!/^0x[a-f0-9]{64}$/.test(txHash)) return NextResponse.json({ error: 'Invalid transaction hash' }, { status: 400 });

  // Already recorded? Nothing more to do.
  const { data: existing, error: lookupError } = await supabaseAdmin
    .from('activity_ledger').select('tx_hash, kind').eq('tx_hash', txHash).maybeSingle();
  if (lookupError) return NextResponse.json({ error: 'ledger_unavailable' }, { status: 503 });
  if (existing) return NextResponse.json({ recorded: true, kind: existing.kind, already: true });

  const result = await verifyTransaction(txHash, wallet);
  if (!result.ok) {
    if (result.reason === 'pending') return NextResponse.json({ recorded: false, pending: true }, { status: 202 });
    return NextResponse.json({ recorded: false, reason: result.reason });
  }

  const { error } = await supabaseAdmin
    .from('activity_ledger')
    .upsert({ ...result.row, source: 'app' }, { onConflict: 'tx_hash', ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: 'ledger_unavailable' }, { status: 503 });

  return NextResponse.json({ recorded: true, kind: result.row.kind });
}
