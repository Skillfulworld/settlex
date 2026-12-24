/**
 * POST /api/tasks/claim   (signed-in wallet only)
 *
 * Returns a signed voucher the wallet submits to SettleXPoints.claimTask().
 * A voucher is issued only when the wallet has earned a NEW claim today:
 *   verified swaps (or USDC sends) today  >  claims already made on-chain today,
 * up to the task's daily limit. The activity comes from the verified ledger, not the browser.
 *
 * Body:    { taskId: 'TASK_SWAP' | 'TASK_SEND' }
 * Returns: { voucher: { taskId, day, nonce, sig } }
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import {
  TASK_LIMITS, claimsToday, progressToday, discoverToday, readyCount, taskNonce, taskHash, simulateClaim,
  type TaskKey,
} from '@/lib/ledger/tasks';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const LABEL: Record<'TASK_SWAP' | 'TASK_SEND', { what: string; where: string }> = {
  TASK_SWAP: { what: 'swap', where: 'swaps' },
  TASK_SEND: { what: 'USDC send', where: 'USDC sends' },
};

export async function POST(req: NextRequest) {
  try {
    const wallet = await getSessionWallet(req);
    if (!wallet) return NextResponse.json({ error: 'Please sign in with your wallet first.' }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as { taskId?: string };
    const taskId = body.taskId as TaskKey | undefined;
    if (taskId !== 'TASK_SWAP' && taskId !== 'TASK_SEND') {
      return NextResponse.json({ error: 'Unknown task' }, { status: 400 });
    }

    const signerKey = process.env.SETTLEX_SIGNER_PRIVATE_KEY;
    if (!signerKey) return NextResponse.json({ error: 'Task claims are not available right now.' }, { status: 503 });

    // What has this wallet earned, and what has it already claimed?
    let [progress, claims] = await Promise.all([progressToday(wallet), claimsToday(wallet)]);
    if (readyCount(taskId, progress, claims) === 0) {
      // The browser may have missed reporting an action (tab closed right after a swap): look once more.
      await discoverToday(wallet).catch(() => {});
      [progress, claims] = await Promise.all([progressToday(wallet), claimsToday(wallet)]);
    }

    const limit = TASK_LIMITS[taskId];
    if (claims[taskId] >= limit) {
      return NextResponse.json({ error: `You've claimed all ${limit} ${LABEL[taskId].where} for today. Come back tomorrow.` }, { status: 403 });
    }
    if (readyCount(taskId, progress, claims) === 0) {
      const done = taskId === 'TASK_SWAP' ? progress.swaps : progress.sends;
      return NextResponse.json({
        error: done === 0
          ? `We haven't seen a ${LABEL[taskId].what} from you today yet. Make one, then claim.`
          : `Each ${LABEL[taskId].what} earns one claim. You've made ${done} today and claimed ${claims[taskId]}. Make another to claim again.`,
      }, { status: 403 });
    }

    const { keccak256, encodePacked } = await import('viem');
    const { privateKeyToAccount } = await import('viem/accounts');
    const day = BigInt(Math.floor(Date.now() / 1000 / 86400));
    const nonce = await taskNonce(wallet);
    const idHash = taskHash(taskId);

    // Sign: keccak256(abi.encodePacked(user, taskId, day, nonce))
    const messageHash = keccak256(encodePacked(
      ['address', 'bytes32', 'uint256', 'uint256'],
      [wallet as `0x${string}`, idHash, day, nonce],
    ));
    const account = privateKeyToAccount(signerKey as `0x${string}`);
    const sig = await account.signMessage({ message: { raw: messageHash } });

    // Never hand a wallet a transaction the contract would reject: test it against the live contract first.
    const sim = await simulateClaim(wallet, { taskId: idHash, day, nonce, sig });
    if (!sim.ok) {
      console.error('[tasks/claim] contract rejected the voucher:', sim.reason, 'signer=', account.address);
      if (sim.reason === 'TaskAlreadyMaxClaimed') {
        return NextResponse.json({ error: 'You have already claimed everything available for this task today.' }, { status: 409 });
      }
      if (sim.reason === 'StaleVoucher') {
        return NextResponse.json({ error: 'The day just rolled over. Please try again in a moment.' }, { status: 409 });
      }
      if (sim.reason === 'EnforcedPause') {
        return NextResponse.json({ error: 'Points claims are paused right now. Please try again later.' }, { status: 503 });
      }
      return NextResponse.json({
        error: 'Task points are temporarily unavailable while we fix a setup problem. Your progress is saved, so please try again later.',
        code: sim.reason === 'InvalidSignature' ? 'signer_mismatch' : 'rejected',
      }, { status: 503 });
    }

    return NextResponse.json({ voucher: { taskId: idHash, day: day.toString(), nonce: nonce.toString(), sig } });
  } catch (err) {
    console.error('[tasks/claim]', err);
    return NextResponse.json({ error: 'We could not verify your activity just now. Please try again in a moment.' }, { status: 503 });
  }
}
