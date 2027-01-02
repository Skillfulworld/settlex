import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import { loadPointsHistory } from '@/lib/pointsHistory';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** GET /api/points/history[?force=1]: the signed-in wallet's points history, rebuilt from the chain. */
export async function GET(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Please sign in with your wallet.' }, { status: 401 });
  try {
    const data = await loadPointsHistory(wallet, new URL(req.url).searchParams.get('force') === '1');
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    const unavailable = e instanceof Error && e.message === 'history_unavailable';
    console.error('[points/history]', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: unavailable ? 'History is temporarily unavailable. Please try again soon.' : 'We could not load your history right now. Please try again.' },
      { status: 503 },
    );
  }
}
