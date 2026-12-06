/**
 * POST /api/swap/peach
 *
 * Asks Peach's Arc Aggregator (Router V2, Direct Allowance) for a quote and a prepared,
 * signed swap transaction, applies the platform fee as Peach's custom output fee, and
 * validates everything before returning it. Read-only: nothing is signed or sent here.
 *
 * Body:    { fromToken, toToken, amount, userAddress }
 * Returns: { available: true, quote: PeachQuote } or { available: false, reason }
 * A non-available answer is never an error for the app: the Uniswap route is used instead.
 */
import { NextRequest, NextResponse } from 'next/server';
import { parseUnits, isAddress } from 'viem';
import { getSwapFeeConfig } from '@/lib/swapFee';
import {
  PEACH_API, PEACH_ROUTER_V2, PEACH_DEADLINE_SECS, sameAddress, type PeachQuote,
} from '@/lib/peach';

export const dynamic = 'force-dynamic';

const TOKENS: Record<string, { address: string; decimals: number }> = {
  USDC:   { address: '0x3600000000000000000000000000000000000000', decimals: 6 }, // arc-studio-allow-onchain-literal
  EURC:   { address: '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1', decimals: 6 }, // arc-studio-allow-onchain-literal
  cirBTC: { address: '0x171a4217b86a807a64eb94757db6849fb4bdbaa0', decimals: 8 }, // arc-studio-allow-onchain-literal
};

const SLIPPAGE_BPS = 50;

const no = (reason: string) => NextResponse.json({ available: false, reason });

export async function POST(request: NextRequest) {
  let body: { fromToken?: string; toToken?: string; amount?: string; userAddress?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }

  const { fromToken, toToken, amount, userAddress } = body;
  if (!fromToken || !toToken || !amount || !userAddress) {
    return NextResponse.json({ error: 'Missing required fields.' }, { status: 400 });
  }
  const tin = TOKENS[fromToken];
  const tout = TOKENS[toToken];
  if (!tin || !tout || tin.address === tout.address) return NextResponse.json({ error: 'Unknown or identical tokens.' }, { status: 400 });
  if (!isAddress(userAddress)) return NextResponse.json({ error: 'Invalid wallet address.' }, { status: 400 });
  if (!/^\d*\.?\d+$/.test(amount) || parseFloat(amount) <= 0) return NextResponse.json({ error: 'Invalid amount.' }, { status: 400 });

  let amountIn: bigint;
  try { amountIn = parseUnits(amount, tin.decimals); } catch { return NextResponse.json({ error: 'Invalid amount.' }, { status: 400 }); }

  const fee = getSwapFeeConfig();
  const qs = new URLSearchParams({
    from: tin.address,
    target: tout.address,
    amount: amountIn.toString(),
    executor: userAddress,
    by_amount_in: 'true',
    v: '1001500',
    slippage_bps: String(SLIPPAGE_BPS),
    deadline_secs: String(PEACH_DEADLINE_SECS),
  });
  if (fee) {
    qs.set('custom_fee_bps', String(fee.bips));
    qs.set('custom_fee_receiver', fee.recipient);
  }

  let json: { code?: number; msg?: string; data?: Record<string, unknown> };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${PEACH_API}/router/swap/allowance?${qs}`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return no(`Peach returned HTTP ${res.status}.`);
    json = await res.json();
  } catch {
    return no('Peach did not respond in time.');
  }

  if (json.code !== 200 || !json.data) return no(json.msg || 'No Peach route for this pair.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = json.data as any;
  const tx = d.tx;

  // ── Safety checks on what Peach returned ──────────────────────────────────
  if (d.execution_status !== 'TRANSACTION_READY' || d.execution_mode !== 'DIRECT_ALLOWANCE') return no('Peach route is not ready.');
  if (!tx || !sameAddress(tx.to, PEACH_ROUTER_V2) || !sameAddress(d.contracts?.execution_router, PEACH_ROUTER_V2)) return no('Peach returned an unexpected router.');
  if (String(tx.value ?? '0') !== '0') return no('Peach returned a transaction with native value.');
  if (typeof tx.data !== 'string' || !/^0x[0-9a-fA-F]+$/.test(tx.data)) return no('Peach returned invalid calldata.');
  if (!sameAddress(d.executor, userAddress) || !sameAddress(d.payer, userAddress) || !sameAddress(d.recipient, userAddress)) return no('Peach returned a different recipient.');
  if (String(d.amount_in) !== amountIn.toString() || d.is_partial_fill) return no('Peach could only fill part of this amount.');
  if (fee && (d.custom_fee_bps !== fee.bips || !sameAddress(d.custom_fee_receiver, fee.recipient))) return no('Peach fee terms did not match.');
  if (!fee && Number(d.custom_fee_bps ?? 0) !== 0) return no('Peach applied an unexpected fee.');

  const net = BigInt(d.expect_amount_out);
  const min = BigInt(tx.amount_out_min);
  if (net <= BigInt(0) || min <= BigInt(0) || min > net) return no('Peach returned an invalid output.');

  const quote: PeachQuote = {
    amountIn: amountIn.toString(),
    grossOut: String(d.amount_out),
    netOut: net.toString(),
    minNetOut: min.toString(),
    feeBips: Number(d.custom_fee_bps ?? 0),
    feeAmount: String(d.custom_fee_amount ?? '0'),
    protocolCutBps: Number(d.protocol_cut_bps ?? 0),
    slippageBps: SLIPPAGE_BPS,
    quoteTs: Number(d.quote_ts) || Date.now(),
    deadlineSecs: PEACH_DEADLINE_SECS,
    tx: { to: tx.to, data: tx.data, value: '0' },
  };

  return NextResponse.json({ available: true, quote });
}
