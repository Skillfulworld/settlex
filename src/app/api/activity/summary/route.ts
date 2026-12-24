/**
 * GET /api/activity/summary   (signed-in wallet only)
 *
 * This month's SettleX activity for the signed-in wallet, from the verified ledger
 * (every transaction was re-read from Arc before it was recorded).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const KINDS = ['send', 'swap', 'bridge', 'checkin', 'task'] as const;
type Kind = (typeof KINDS)[number];

export async function GET(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Please sign in with your wallet first.' }, { status: 401 });

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const { data, error } = await supabaseAdmin
    .from('activity_ledger')
    .select('kind, volume_usd')
    .eq('wallet', wallet.toLowerCase())
    .gte('block_time', monthStart)
    .limit(5000);
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 });

  const byKind = Object.fromEntries(KINDS.map((k) => [k, { transactions: 0, volumeUsd: 0 }])) as Record<Kind, { transactions: number; volumeUsd: number }>;
  let volumeUsd = 0;
  for (const r of data ?? []) {
    const k = r.kind as Kind;
    if (!byKind[k]) continue;
    const v = Number(r.volume_usd ?? 0) || 0;
    byKind[k].transactions += 1;
    byKind[k].volumeUsd += v;
    volumeUsd += v;
  }
  return NextResponse.json(
    { month: monthStart.slice(0, 7), transactions: data?.length ?? 0, volumeUsd, byKind },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
