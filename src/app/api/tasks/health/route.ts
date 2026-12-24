/**
 * GET /api/tasks/health   (public, no secrets)
 *
 * Says whether the server's task-signing key is the one the points contract trusts.
 * Only public information is returned: the signing ADDRESS (never the key) and the contract's operator address.
 */
import { NextResponse } from 'next/server';
import { privateKeyToAccount } from 'viem/accounts';
import { contractSigningInfo } from '@/lib/ledger/tasks';

export const dynamic = 'force-dynamic';

export async function GET() {
  const key = process.env.SETTLEX_SIGNER_PRIVATE_KEY;
  let signer: string | null = null;
  let keyProblem: string | null = null;
  if (!key) keyProblem = 'SETTLEX_SIGNER_PRIVATE_KEY is not set';
  else {
    try { signer = privateKeyToAccount(key as `0x${string}`).address; }
    catch { keyProblem = 'SETTLEX_SIGNER_PRIVATE_KEY is not a valid private key (it must start with 0x and have 64 hex characters)'; }
  }
  try {
    const { operator, paused } = await contractSigningInfo();
    return NextResponse.json({
      ok: !!signer && signer.toLowerCase() === operator.toLowerCase() && !paused,
      signer,
      operator,
      signerMatchesOperator: !!signer && signer.toLowerCase() === operator.toLowerCase(),
      paused,
      problem: keyProblem,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, signer, problem: keyProblem ?? 'Could not read the contract right now' }, { status: 503 });
  }
}
