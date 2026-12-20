/**
 * Runs a bridge the user confirmed on a Penny card.
 *
 * The same Circle App Kit call the Bridge screen makes. The wallet asks for each step separately
 * (approve, send on the source chain, receive on the destination chain). Kept in its own file so the
 * Bridge screen is untouched.
 */
import { AppKit } from '@circle-fin/app-kit';
import { createViemAdapterFromProvider } from '@circle-fin/adapter-viem-v2';
import { BRIDGE_CHAIN_INFO, type BridgeCardData, type BridgeStepInfo } from '../bridgeCard';

/* eslint-disable @typescript-eslint/no-explicit-any */
let _kit: AppKit | null = null;
const getKit = () => (_kit ??= new AppKit());

export interface BridgeDeps {
  makeAdapter: (provider: unknown) => Promise<unknown>;
  bridge: (params: any) => Promise<any>;
}
const defaultDeps: BridgeDeps = {
  makeAdapter: (provider) => createViemAdapterFromProvider({ provider: provider as any }),
  bridge: (params) => getKit().bridge(params),
};

/** Ask the wallet to switch to the source chain (adding it if the wallet does not know it). */
export async function switchWalletToChain(provider: any, chainName: BridgeCardData['fromChain']): Promise<boolean> {
  const info = BRIDGE_CHAIN_INFO[chainName];
  const hexId = `0x${info.chainId.toString(16)}`;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] });
    return true;
  } catch (e: unknown) {
    if ((e as { code?: number })?.code !== 4902) return false;
    try {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: hexId,
          chainName: info.label,
          nativeCurrency: chainName === 'Arc' ? { name: 'USDC', symbol: 'USDC', decimals: 18 } : { name: 'ETH', symbol: 'ETH', decimals: 18 },
          rpcUrls: chainName === 'Arc' ? ['https://rpc.mainnet.arc.io'] : [], // arc-studio-allow-onchain-literal
          blockExplorerUrls: [info.explorer],
        }],
      });
      return true;
    } catch { return false; }
  }
}

export type BridgeOutcome = { steps: BridgeStepInfo[]; srcTxHash: string | null; dstTxHash: string | null; srcExplorerUrl: string | null; dstExplorerUrl: string | null };

export async function executeBridge(opts: {
  card: BridgeCardData;
  provider: unknown;
  onSteps?: (steps: BridgeStepInfo[]) => void;
  deps?: BridgeDeps;
  /** Switches the wallet to the source chain first; injectable for tests. */
  switchChain?: (provider: any, chain: BridgeCardData['fromChain']) => Promise<boolean>;
}): Promise<BridgeOutcome> {
  const { card, provider, onSteps } = opts;
  const deps = opts.deps ?? defaultDeps;
  const switchChain = opts.switchChain ?? switchWalletToChain;

  const ok = await switchChain(provider, card.fromChain);
  if (!ok) throw new Error(`Please switch your wallet to ${BRIDGE_CHAIN_INFO[card.fromChain].label} and try again.`);

  onSteps?.([
    { name: 'approve', state: 'active' },
    { name: 'burn', state: 'pending' },
    { name: 'fetchAttestation', state: 'pending' },
    { name: 'mint', state: 'pending' },
  ]);

  const adapter = await deps.makeAdapter(provider);
  const result = await deps.bridge({
    from: { adapter, chain: card.fromChain },
    to: { adapter, chain: card.toChain },
    amount: card.amount,
    // The platform fee is added on top of the amount and paid in USDC on the source chain
    ...(card.feeAmount && card.feeRecipient ? { config: { customFee: { value: card.feeAmount, recipientAddress: card.feeRecipient } } } : {}),
  });

  if (result?.state !== 'success') throw new Error(`The bridge ended in state: ${result?.state ?? 'unknown'}.`);

  const steps: BridgeStepInfo[] = (result.steps ?? []).map((s: any) => ({
    name: String(s.name),
    state: s.state === 'success' ? 'success' : s.state === 'error' ? 'error' : 'pending',
    txHash: s.txHash,
    explorerUrl: s.explorerUrl,
  }));
  const burn = steps.find((s) => s.name === 'burn');
  const mint = steps.find((s) => s.name === 'mint');
  return {
    steps: steps.length ? steps.map((s) => (s.state === 'pending' ? { ...s, state: 'success' as const } : s)) : [],
    srcTxHash: burn?.txHash ?? null,
    dstTxHash: mint?.txHash ?? null,
    srcExplorerUrl: burn?.explorerUrl ?? null,
    dstExplorerUrl: mint?.explorerUrl ?? null,
  };
}
