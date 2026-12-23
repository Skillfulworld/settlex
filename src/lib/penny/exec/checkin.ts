/**
 * Daily check-in, run from Penny's card. Same steps as the Points page:
 *   1. If the points contract may not take the 0.01 USDC fee yet, approve exactly that amount.
 *   2. Call checkIn().
 * Unlike the page, each transaction is checked on-chain: a reverted transaction is an error, never a success.
 */
import {
  CHECK_IN_FEE, SETTLEX_POINTS_ADDRESS, USDC_ADDRESS,
  encodeAddress, encodeSelector, encodeUint256, readAllowance,
} from '@/hooks/usePoints';
import { withAttribution } from '@/lib/attribution';

type Provider = { request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown> };
export type CheckInProgress = 'approving' | 'confirming';

async function waitForSuccess(provider: Provider, txHash: string, maxWaitMs = 90_000, pollMs = 2000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const receipt = (await provider.request({ method: 'eth_getTransactionReceipt', params: [txHash] })) as { status?: string } | null;
    if (receipt) {
      if (receipt.status && receipt.status !== '0x1' && receipt.status !== '0x01') throw new Error('The transaction failed on chain.');
      return;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error('The transaction is taking too long. Check your wallet or the Activity page before trying again.');
}

export async function executeCheckIn(opts: {
  provider: Provider;
  account: string;
  onProgress?: (p: CheckInProgress) => void;
  pollMs?: number;
}): Promise<{ txHash: string }> {
  const { provider, account, onProgress, pollMs } = opts;

  const allowance = await readAllowance(account);
  if (allowance < CHECK_IN_FEE) {
    onProgress?.('approving');
    const approveHash = (await provider.request({
      method: 'eth_sendTransaction',
      params: [{
        from: account,
        to: USDC_ADDRESS,
        data: encodeSelector('approve(address,uint256)') + encodeAddress(SETTLEX_POINTS_ADDRESS) + encodeUint256(CHECK_IN_FEE),
      }],
    })) as string;
    await waitForSuccess(provider, approveHash, 90_000, pollMs);
  }

  onProgress?.('confirming');
  const txHash = (await provider.request({
    method: 'eth_sendTransaction',
    params: [{ from: account, to: SETTLEX_POINTS_ADDRESS, data: withAttribution(encodeSelector('checkIn()')) }],
  })) as string;
  await waitForSuccess(provider, txHash, 90_000, pollMs);
  return { txHash };
}
