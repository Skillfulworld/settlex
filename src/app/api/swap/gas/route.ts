import { NextResponse } from 'next/server';
import { FALLBACK_GWEI } from '@/lib/gasEstimate';

export const dynamic = 'force-dynamic';

const ARC_RPC = 'https://rpc.mainnet.arc.io'; // arc-studio-allow-onchain-literal
let cache: { at: number; gwei: number; live: boolean } | null = null;

/** Live Arc gas price (cached for 15 seconds). Falls back to a typical value if Arc can't be reached. */
export async function GET() {
  const now = Date.now();
  if (cache && now - cache.at < 15_000) return NextResponse.json({ gwei: cache.gwei, live: cache.live });
  try {
    const res = await fetch(ARC_RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_gasPrice', params: [] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    const j = await res.json();
    const gwei = Number(BigInt(j.result)) / 1e9;
    if (!Number.isFinite(gwei) || gwei <= 0) throw new Error('bad gas price');
    cache = { at: now, gwei, live: true };
    return NextResponse.json({ gwei, live: true });
  } catch {
    return NextResponse.json({ gwei: cache?.gwei ?? FALLBACK_GWEI, live: false });
  }
}
