/**
 * GET /api/stats/export  (public)
 * CSV of every verified SettleX transaction hash, so anyone can check each one on the Arc explorer.
 * Wallet addresses are left out. Add ?all=1 to include SettleX's own wallets.
 */
import { NextRequest, NextResponse } from 'next/server';
import { loadLedgerRows, teamWallets, toCsv } from '@/lib/ledger/stats';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const includeTeam = req.nextUrl.searchParams.get('all') === '1';
  const rows = await loadLedgerRows();
  if (!rows) return NextResponse.json({ error: 'ledger_unavailable' }, { status: 503 });
  const team = new Set(teamWallets());
  const used = includeTeam ? rows : rows.filter((r) => !team.has(r.wallet.toLowerCase()));
  return new NextResponse(toCsv(used), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="settlex-verified-transactions.csv"',
      'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
    },
  });
}
