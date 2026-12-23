/**
 * Runs a swap that the user confirmed on a Penny card.
 *
 * This repeats, step for step, what the Swap screen does (approve the exact amount, then send the
 * swap), so the same wallet prompts appear. It lives in its own file so the Swap screen is untouched.
 * Every wallet action is a separate prompt: nothing is batched or hidden.
 */
import { createPublicClient, createWalletClient, custom, erc20Abi, http, parseUnits, type Hex } from 'viem';
import { arc } from 'viem/chains';
import { ROUTER_FEE_ABI, encodeFeeSwapCalls } from '@/lib/swapFee';
import { PEACH_ROUTER_V2, PEACH_MIN_SECS_LEFT, assertPeachTx, peachSecsLeft } from '@/lib/peach';
import type { SwapCardData } from '../swapQuote';
import { ATTRIBUTION_SUFFIX } from '@/lib/attribution';

const ARC_RPC = 'https://rpc.mainnet.arc.io'; // arc-studio-allow-onchain-literal
const ROUTER = '0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77' as Hex; // arc-studio-allow-onchain-literal — Uniswap V3 SwapRouter02
const MAX_FEE = parseUnits('20', 9); // Arc minimum gas price: 20 gwei

const ROUTER_ABI = [{
  name: 'exactInputSingle', type: 'function', stateMutability: 'payable',
  inputs: [{ name: 'params', type: 'tuple', components: [
    { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' }, { name: 'fee', type: 'uint24' },
    { name: 'recipient', type: 'address' }, { name: 'amountIn', type: 'uint256' },
    { name: 'amountOutMinimum', type: 'uint256' }, { name: 'sqrtPriceLimitX96', type: 'uint160' },
  ] }],
  outputs: [{ name: 'amountOut', type: 'uint256' }],
}] as const;

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SwapClients {
  walletClient: any;
  publicClient: any;
}

export const defaultClients = (provider: unknown, account: Hex): SwapClients => ({
  walletClient: createWalletClient({ chain: arc, transport: custom(provider as any), account }),
  publicClient: createPublicClient({ chain: arc, transport: http(ARC_RPC) }), // arc-studio-allow-onchain-literal
});

export type SwapProgress = 'approving' | 'swapping';
export type SwapOutcome =
  | { status: 'success'; txHash: string }
  /** The prepared route expired while the user was approving: get a fresh quote and ask again. */
  | { status: 'requote' };

export async function executeSwap(opts: {
  card: SwapCardData;
  provider: unknown;
  account: string;
  onProgress?: (p: SwapProgress) => void;
  /** Injected for tests; the real app uses the wallet's provider. */
  clients?: SwapClients;
  doFetch?: typeof fetch;
}): Promise<SwapOutcome> {
  const { card, provider, onProgress } = opts;
  const account = opts.account as Hex;
  const doFetch = opts.doFetch ?? fetch;
  const { walletClient, publicClient } = opts.clients ?? defaultClients(provider, account);

  /** Approve exactly the amount being swapped, only when the current allowance is smaller. */
  const approveIfNeeded = async (token: Hex, spender: Hex, amount: bigint): Promise<boolean> => {
    const allowance: bigint = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, spender] });
    if (allowance >= amount) return false;
    onProgress?.('approving');
    const hash: Hex = await walletClient.writeContract({
      address: token, abi: erc20Abi, functionName: 'approve', args: [spender, amount], account, maxFeePerGas: MAX_FEE,
    });
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error('The approval did not go through. Nothing was swapped.');
    return true;
  };

  const confirmed = async (hash: Hex): Promise<SwapOutcome> => {
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error('The swap failed on chain. No funds were swapped.');
    return { status: 'success', txHash: hash };
  };

  // ── Peach: approve the exact amount, then send Peach's prepared transaction ──
  if (card.route === 'peach') {
    const peach = card.peach;
    if (!peach) throw new Error('This quote is no longer available. Please ask me again.');
    assertPeachTx(peach, account);                                    // right router, right recipient, no native value
    if (peachSecsLeft(peach) < PEACH_MIN_SECS_LEFT) return { status: 'requote' };
    const tokenIn = peachTokenIn(card);
    await approveIfNeeded(tokenIn, PEACH_ROUTER_V2, BigInt(peach.amountIn));
    if (peachSecsLeft(peach) < PEACH_MIN_SECS_LEFT) return { status: 'requote' };   // approving took too long
    onProgress?.('swapping');
    const hash: Hex = await walletClient.sendTransaction({
      to: peach.tx.to, data: peach.tx.data, value: BigInt(0), account, chain: arc, maxFeePerGas: MAX_FEE,
    });
    return confirmed(hash);
  }

  // ── Uniswap V3: ask the server for the fee settings, approve, then swap (with the platform fee if on) ──
  const quote = card.uniswap;
  if (!quote) throw new Error('This quote is no longer available. Please ask me again.');
  const res = await doFetch('/api/swap/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fromToken: card.fromToken, toToken: card.toToken, amount: card.amountIn,
      minAmountOut: quote.minAmountOut, fee: quote.fee, userAddress: account, outDecimals: quote.outDecimals,
    }),
  });
  const env = await res.json();
  if (!res.ok) throw new Error(env?.error ?? `Could not prepare the swap (${res.status}).`);

  const amountIn = BigInt(quote.amountIn);
  await approveIfNeeded(quote.tokenInAddress, ROUTER, amountIn);
  onProgress?.('swapping');

  const feeBips = Number(env.feeBips ?? 0);
  const feeRecipient = env.feeRecipient as Hex | null;
  const useFee = feeBips > 0 && !!feeRecipient && quote.platformFeeBips === feeBips;
  const hash: Hex = useFee
    ? await walletClient.writeContract({
        address: ROUTER, abi: ROUTER_FEE_ABI, functionName: 'multicall',
        args: [BigInt(env.deadline), encodeFeeSwapCalls({
          tokenIn: quote.tokenInAddress, tokenOut: quote.tokenOutAddress, poolFee: quote.fee, amountIn,
          minAmountOut: BigInt(quote.minAmountOut), user: account, feeBips, feeRecipient: feeRecipient as Hex,
        })],
        account, dataSuffix: ATTRIBUTION_SUFFIX, maxFeePerGas: MAX_FEE,
      })
    : await walletClient.writeContract({
        address: ROUTER, abi: ROUTER_ABI, functionName: 'exactInputSingle',
        args: [{
          tokenIn: quote.tokenInAddress, tokenOut: quote.tokenOutAddress, fee: quote.fee, recipient: account,
          amountIn, amountOutMinimum: BigInt(quote.minAmountOut), sqrtPriceLimitX96: BigInt(0),
        }],
        account, dataSuffix: ATTRIBUTION_SUFFIX, maxFeePerGas: MAX_FEE,
      });
  return confirmed(hash);
}

/** Peach's quote does not carry the token address; the Uniswap quote or the token list does. */
const TOKEN_ADDRESS: Record<string, Hex> = {
  USDC: '0x3600000000000000000000000000000000000000', // arc-studio-allow-onchain-literal
  EURC: '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1', // arc-studio-allow-onchain-literal
  cirBTC: '0x171a4217b86a807a64eb94757db6849fb4bdbaa0', // arc-studio-allow-onchain-literal
};
function peachTokenIn(card: SwapCardData): Hex {
  const addr = TOKEN_ADDRESS[card.fromToken];
  if (!addr) throw new Error('Unsupported token.');
  return addr;
}

/** True when the wallet rejected the request (the user pressed reject). */
export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: number; message?: string; shortMessage?: string; cause?: { code?: number } };
  const text = `${e?.message ?? ''} ${e?.shortMessage ?? ''}`.toLowerCase();
  return e?.code === 4001 || e?.cause?.code === 4001 || text.includes('user rejected') || text.includes('user denied') || text.includes('rejected the request');
}
