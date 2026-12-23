/**
 * GET /api/stats  (public)
 * Aggregated, verified SettleX activity on Arc. No wallet addresses are returned.
 * Add ?all=1 to include SettleX's own wallets (they are excluded by default).
 */
import { NextRequest, NextResponse } from 'next/server';
import { computeStats, loadLedgerRows, teamWallets } from '@/lib/ledger/stats';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const includeTeam = req.nextUrl.searchParams.get('all') === '1';
  const rows = await loadLedgerRows();
  if (!rows) return NextResponse.json({ error: 'ledger_unavailable' }, { status: 503 });
  const stats = computeStats(rows, { excluded: teamWallets(), includeTeam });
  return NextResponse.json(stats, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
}
