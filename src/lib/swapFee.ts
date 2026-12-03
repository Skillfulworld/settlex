import { encodeFunctionData, isAddress, type Hex } from 'viem';

/**
 * Platform fee on swaps.
 *
 * The fee is taken inside the same transaction as the swap using Uniswap
 * SwapRouter02's own fee sweep: the swap pays the router, then
 * sweepTokenWithFee() sends (100% - fee) to the user and the fee to the
 * platform wallet. One signature, fully atomic. The router caps the fee at 1%.
 */

export const MAX_FEE_BIPS = 100; // router limit: 1%

// SwapRouter02 sentinel: "pay the router itself" so sweepTokenWithFee can split it.
export const ROUTER_ADDRESS_THIS = '0x0000000000000000000000000000000000000002' as Hex; // arc-studio-allow-onchain-literal

export type SwapFeeConfig = { bips: number; recipient: Hex };

/**
 * Server-side: read the fee config from env at request time.
 * Returns null (fee disabled) when unset or invalid, so swaps still work.
 */
export function getSwapFeeConfig(): SwapFeeConfig | null {
  const bips = Number(process.env.NEXT_PUBLIC_SWAP_FEE_BIPS ?? '0');
  const recipient = process.env.NEXT_PUBLIC_SWAP_FEE_RECIPIENT ?? '';
  if (!Number.isInteger(bips) || bips <= 0 || bips > MAX_FEE_BIPS) return null;
  if (!isAddress(recipient)) return null;
  return { bips, recipient: recipient as Hex };
}

/** Fee taken from a gross output amount (rounds down, matching the router). */
export function feeOf(gross: bigint, bips: number): bigint {
  return (gross * BigInt(bips)) / BigInt(10000);
}

export const ROUTER_FEE_ABI = [
  {
    name: 'multicall',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      { name: 'deadline', type: 'uint256' },
      { name: 'data', type: 'bytes[]' },
    ],
    outputs: [{ name: '', type: 'bytes[]' }],
  },
  {
    name: 'sweepTokenWithFee',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'amountMinimum', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'feeBips', type: 'uint256' },
      { name: 'feeRecipient', type: 'address' },
    ],
    outputs: [],
  },
] as const;

const EXACT_INPUT_SINGLE_ABI = [
  {
    name: 'exactInputSingle',
    type: 'function',
    stateMutability: 'payable',
    inputs: [{
      name: 'params', type: 'tuple',
      components: [
        { name: 'tokenIn',           type: 'address' },
        { name: 'tokenOut',          type: 'address' },
        { name: 'fee',               type: 'uint24'  },
        { name: 'recipient',         type: 'address' },
        { name: 'amountIn',          type: 'uint256' },
        { name: 'amountOutMinimum',  type: 'uint256' },
        { name: 'sqrtPriceLimitX96', type: 'uint160' },
      ],
    }],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
] as const;

/**
 * Build the two inner calls for router.multicall(deadline, [swap, sweep]).
 * minAmountOut is the gross slippage floor; the router checks it before the
 * fee is split, so the user's guaranteed minimum is minAmountOut - fee.
 */
export function encodeFeeSwapCalls(p: {
  tokenIn: Hex;
  tokenOut: Hex;
  poolFee: number;
  amountIn: bigint;
  minAmountOut: bigint;
  user: Hex;
  feeBips: number;
  feeRecipient: Hex;
}): Hex[] {
  const swap = encodeFunctionData({
    abi: EXACT_INPUT_SINGLE_ABI,
    functionName: 'exactInputSingle',
    args: [{
      tokenIn: p.tokenIn,
      tokenOut: p.tokenOut,
      fee: p.poolFee,
      recipient: ROUTER_ADDRESS_THIS,
      amountIn: p.amountIn,
      amountOutMinimum: p.minAmountOut,
      sqrtPriceLimitX96: BigInt(0),
    }],
  });
  const sweep = encodeFunctionData({
    abi: ROUTER_FEE_ABI,
    functionName: 'sweepTokenWithFee',
    args: [p.tokenOut, p.minAmountOut, p.user, BigInt(p.feeBips), p.feeRecipient],
  });
  return [swap, sweep];
}
