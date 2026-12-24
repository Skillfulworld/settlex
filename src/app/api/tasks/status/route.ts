/**
 * GET /api/tasks/status[?discover=1]   (signed-in wallet only)
 * Today's verified swaps and sends, and how many claims were already made on-chain.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import { TASK_LIMITS, claimsToday, progressToday, discoverToday, readyCount, utcDayStart } from '@/lib/ledger/tasks';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  try {
    if (new URL(req.url).searchParams.get('discover') === '1') await discoverToday(wallet).catch(() => {});
    const [progress, claims] = await Promise.all([progressToday(wallet), claimsToday(wallet)]);
    return NextResponse.json({
      day: utcDayStart().slice(0, 10),
      swaps: progress.swaps,
      sends: progress.sends,
      claims,
      limits: TASK_LIMITS,
      ready: {
        TASK_SWAP: readyCount('TASK_SWAP', progress, claims),
        TASK_SEND: readyCount('TASK_SEND', progress, claims),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    return NextResponse.json({ error: msg === 'ledger_unavailable' ? 'ledger_unavailable' : 'Could not read task progress right now' }, { status: 503 });
  }
}
