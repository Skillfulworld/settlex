/**
 * Sends USDC on Arc Mainnet for Penny. This is the same single call the Send page uses
 * (Circle App Kit `send` with the user's own wallet), so the user still signs in their wallet.
 * The Send page itself is not touched.
 */
import { BridgeChain } from '@circle-fin/app-kit';
import { getAppKitInstance } from '@/context/WalletContext';

export interface SendResult { txHash: string | null; explorerUrl: string | null }

export async function executeSend(opts: { adapter: unknown; to: string; amount: string }): Promise<SendResult> {
  const kit = getAppKitInstance();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const params: any = {
    from: { adapter: opts.adapter, chain: BridgeChain.Arc },
    to: opts.to,
    amount: opts.amount,
    token: 'USDC',
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = (await kit.send(params)) as any;
  return {
    txHash: result?.txHash || result?.transactionHash || null,
    explorerUrl: result?.explorerUrl || result?.explorer?.url || null,
  };
}

/** True when the user closed or rejected the wallet prompt. */
export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: number | string; message?: string } | null;
  const msg = (e?.message ?? '').toLowerCase();
  return e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /user (rejected|denied)|rejected the request|denied transaction|user cancel/.test(msg);
}
