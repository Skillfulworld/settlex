"use client";

import { useState, useEffect, useRef } from 'react';
import BridgePanel from '@/components/BridgePanel';
import PageLayout from '@/components/PageLayout';
import { ArrowDown, ChevronDown, CheckCircle2, ExternalLink, Copy, AlertCircle, Loader2 } from 'lucide-react';
import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  erc20Abi,
  parseUnits,
  formatUnits,
  type Hex,
} from 'viem';
import { arc } from 'viem/chains';
import { useWallet } from '@/context/WalletContext';
import { ROUTER_FEE_ABI, encodeFeeSwapCalls } from '@/lib/swapFee';
import { fetchGasEstimate, feesFromGwei, fmtFee, FALLBACK_GWEI, type GasEstimate } from '@/lib/gasEstimate';
import { PEACH_ROUTER_V2, PEACH_MIN_SECS_LEFT, assertPeachTx, peachSecsLeft, type PeachQuote } from '@/lib/peach';
import { ATTRIBUTION_SUFFIX } from '@/lib/attribution';

// ─── Arc Mainnet constants ────────────────────────────────────────────────────
const ARC_RPC      = 'https://rpc.mainnet.arc.io';           // arc-studio-allow-onchain-literal
const ROUTER       = '0x53BF6B0684Ec7eF91e1387Da3D1a1769bC5A6F77' as Hex; // arc-studio-allow-onchain-literal — Uniswap V3 SwapRouter02

// SwapRouter02 exactInputSingle ABI
const ROUTER_ABI = [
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

// ─── Token list ───────────────────────────────────────────────────────────────
const TOKEN_LIST = [
  { symbol: 'USDC',   address: '0x3600000000000000000000000000000000000000' as Hex, decimals: 6 },  // arc-studio-allow-onchain-literal
  { symbol: 'EURC',   address: '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1' as Hex, decimals: 6 },  // arc-studio-allow-onchain-literal
  { symbol: 'cirBTC', address: '0x171a4217b86a807a64eb94757db6849fb4bdbaa0' as Hex, decimals: 8 },  // arc-studio-allow-onchain-literal
] as const;

type TokenSymbol = typeof TOKEN_LIST[number]['symbol'];

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = 'idle' | 'quoting' | 'quoted' | 'approving' | 'swapping' | 'success' | 'error';

type Quote = {
  fromToken: string; toToken: string;
  tokenInAddress: Hex; tokenOutAddress: Hex;
  inDecimals: number; outDecimals: number;
  amountIn: string; amountOut: string; minAmountOut: string;
  platformFeeBips: number; platformFeeAmount: string;
  netAmountOut: string; minNetAmountOut: string;
  fee: number;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmt(raw: string | bigint, decimals: number, dp = 6): string {
  const n = typeof raw === 'bigint' ? raw : BigInt(raw);
  return parseFloat(formatUnits(n, decimals)).toLocaleString(undefined, {
    minimumFractionDigits: 2, maximumFractionDigits: dp,
  });
}

// ─── Token Dropdown ───────────────────────────────────────────────────────────
function TokenDropdown({
  value, onChange, exclude, disabled,
}: {
  value: TokenSymbol; onChange: (t: TokenSymbol) => void; exclude?: TokenSymbol; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handle = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  const options = TOKEN_LIST.filter(t => t.symbol !== exclude);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center justify-between rounded-2xl bg-[#F2F3F5] px-3.5 py-2 text-[15px] font-semibold text-[#1C1C1E] transition-colors hover:bg-[#E8E9EC] disabled:opacity-50"
      >
        <span>{value}</span>
        <ChevronDown className={`h-4 w-4 text-[#5A6178] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-black/5">
          {options.map(t => (
            <button
              key={t.symbol}
              type="button"
              onClick={() => { onChange(t.symbol as TokenSymbol); setOpen(false); }}
              className={`flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm font-semibold transition-colors hover:bg-[#F6F5FF] ${value === t.symbol ? 'text-[#6D5DF6]' : 'text-[#1C1C1E]'}`}
            >
              <span className="h-5 w-5 rounded-full bg-[#EDEBFF] text-[10px] font-bold text-[#6D5DF6] flex items-center justify-center leading-none">
                {t.symbol.slice(0, 1)}
              </span>
              {t.symbol}
              {value === t.symbol && <CheckCircle2 className="ml-auto h-4 w-4 text-[#6D5DF6]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function SwapPage() {
  const { walletProvider, walletAddress, isConnected, connectWallet, switchToArcMainnet, chainId } = useWallet();

  const [mode, setMode] = useState<'swap' | 'bridge'>('swap');

  const [tokenIn,  setTokenIn]  = useState<TokenSymbol>('USDC');
  const [tokenOut, setTokenOut] = useState<TokenSymbol>('EURC');
  const [amountIn, setAmountIn] = useState('');
  const [step,     setStep]     = useState<Step>('idle');
  const [quote,    setQuote]    = useState<Quote | null>(null);
  const [peach,    setPeach]    = useState<PeachQuote | null>(null);
  const [route,    setRoute]    = useState<'uniswap' | 'peach'>('uniswap');
  const [gas,      setGas]      = useState<GasEstimate | null>(null);
  const [notice,   setNotice]   = useState<string | null>(null);
  const [txHash,   setTxHash]   = useState<string | null>(null);
  const [errMsg,   setErrMsg]   = useState<string | null>(null);
  const [copied,   setCopied]   = useState(false);
  const [balanceIn, setBalanceIn] = useState<string | null>(null);
  const [balanceInRaw, setBalanceInRaw] = useState<bigint | null>(null);

  const clearQuotes = () => { setQuote(null); setPeach(null); setNotice(null); };

  const tokenInMeta  = TOKEN_LIST.find(t => t.symbol === tokenIn)!;
  const tokenOutMeta = TOKEN_LIST.find(t => t.symbol === tokenOut)!;
  const isOnArc = chainId && (chainId.toLowerCase() === '0x13b2' || chainId === '5042');
  const fees = gas ?? feesFromGwei(FALLBACK_GWEI, false);
  const busy = step === 'quoting' || step === 'approving' || step === 'swapping';

  // The route the user is looking at (Peach if chosen and available, otherwise Uniswap)
  const bestRoute: 'uniswap' | 'peach' | null =
    quote && peach ? (BigInt(peach.netOut) > BigInt(quote.netAmountOut) ? 'peach' : 'uniswap') : null;
  const sel =
    route === 'peach' && peach
      ? {
          net: peach.netOut, fee: peach.feeAmount, feeBips: peach.feeBips, min: peach.minNetOut,
          decimals: tokenOutMeta.decimals, label: 'Peach aggregator',
        }
      : quote
        ? {
            net: quote.netAmountOut, fee: quote.platformFeeAmount, feeBips: quote.platformFeeBips,
            min: quote.minNetAmountOut, decimals: quote.outDecimals,
            label: `Uniswap V3 · ${(quote.fee / 10000).toFixed(2)}% pool`,
          }
        : null;

  // 25 / 50 / 75% of the available balance of the token being paid
  const fillPercent = (pct: number) => {
    if (balanceInRaw === null || balanceInRaw <= BigInt(0)) return;
    setAmountIn(formatUnits((balanceInRaw * BigInt(pct)) / BigInt(100), tokenInMeta.decimals));
    clearQuotes();
    if (step === 'quoted' || step === 'error') setStep('idle');
  };

  // Fetch balance of tokenIn on Arc Mainnet
  useEffect(() => {
    if (!walletAddress || !isConnected) { setBalanceIn(null); setBalanceInRaw(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const pc = createPublicClient({ chain: arc, transport: http(ARC_RPC) }); // arc-studio-allow-onchain-literal
        const raw = await pc.readContract({
          address: tokenInMeta.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [walletAddress as Hex],
        });
        if (!cancelled) { setBalanceIn(fmt(raw, tokenInMeta.decimals)); setBalanceInRaw(raw); }
      } catch { if (!cancelled) { setBalanceIn('0.00'); setBalanceInRaw(null); } }
    })();
    return () => { cancelled = true; };
  }, [walletAddress, isConnected, tokenIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFlip = () => {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    clearQuotes();
    if (step === 'quoted') setStep('idle');
  };

  const handleReset = () => {
    setStep('idle'); clearQuotes(); setTxHash(null);
    setErrMsg(null); setAmountIn('');
  };

  // ── Get Quote ───────────────────────────────────────────────────────────────
  const handleGetQuote = async () => {
    if (!walletAddress || !amountIn || parseFloat(amountIn) <= 0) return;
    setStep('quoting'); setErrMsg(null); clearQuotes();
    try {
      const body = JSON.stringify({ fromToken: tokenIn, toToken: tokenOut, amount: amountIn, userAddress: walletAddress });
      const post = (url: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      // Ask both routes at once. Peach is optional: if it fails, Uniswap works exactly as before.
      const [uniRes, peachRes] = await Promise.allSettled([
        post('/api/swap/quote').then(async r => ({ ok: r.ok, status: r.status, data: await r.json() })),
        post('/api/swap/peach').then(r => r.json()),
      ]);
      const uni = uniRes.status === 'fulfilled' && uniRes.value.ok ? (uniRes.value.data as Quote) : null;
      const pq = peachRes.status === 'fulfilled' && peachRes.value?.available ? (peachRes.value.quote as PeachQuote) : null;

      if (!uni && !pq) {
        const msg = uniRes.status === 'fulfilled'
          ? (uniRes.value.data?.error ?? `Quote failed (${uniRes.value.status}).`)
          : 'Network error. Please try again.';
        setErrMsg(msg); setStep('error'); return;
      }
      setQuote(uni); setPeach(pq);
      void fetchGasEstimate().then(setGas);
      // Uniswap first (it uses far less network gas). Peach is the default only if Uniswap has no route.
      setRoute(uni ? 'uniswap' : 'peach');
      if (!uni && pq) setNotice('Uniswap has no route for this swap, so Peach is selected.');
      setStep('quoted');
    } catch { setErrMsg('Network error. Please try again.'); setStep('error'); }
  };

  // Re-ask Peach when its prepared transaction is about to expire; the user must confirm the new numbers.
  const refreshPeach = async () => {
    if (!walletAddress) return;
    try {
      const res = await fetch('/api/swap/peach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromToken: tokenIn, toToken: tokenOut, amount: amountIn, userAddress: walletAddress }),
      });
      const data = await res.json();
      if (data?.available) {
        setPeach(data.quote as PeachQuote);
        setNotice('Peach prices were refreshed. Review the new amounts, then confirm again.');
      } else {
        setPeach(null);
        if (quote) { setRoute('uniswap'); setNotice('The Peach route expired, so Uniswap is selected. Review and confirm again.'); }
        else { setErrMsg('The Peach route expired. Please get a new quote.'); setStep('error'); return; }
      }
      setStep('quoted');
    } catch { setErrMsg('Could not refresh the Peach quote. Please try again.'); setStep('error'); }
  };

  // ── Execute swap through Peach (approve exact amount → send Peach's prepared transaction) ──
  const handlePeachSwap = async () => {
    if (!peach || !walletProvider?.request || !walletAddress) return;
    setErrMsg(null); setNotice(null);
    try {
      assertPeachTx(peach, walletAddress);
      if (!isOnArc) {
        setStep('swapping');
        const result = await switchToArcMainnet();
        if (!result.ok) { setErrMsg(result.error ?? 'Could not switch to Arc Mainnet.'); setStep('error'); return; }
      }
      if (peachSecsLeft(peach) < PEACH_MIN_SECS_LEFT) { await refreshPeach(); return; }

      const account = walletAddress as Hex;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const walletClient = createWalletClient({ chain: arc, transport: custom(walletProvider as any), account });
      const publicClient = createPublicClient({ chain: arc, transport: http(ARC_RPC) }); // arc-studio-allow-onchain-literal
      const amountInBig = BigInt(peach.amountIn);

      const allowance = await publicClient.readContract({
        address: tokenInMeta.address, abi: erc20Abi, functionName: 'allowance', args: [account, PEACH_ROUTER_V2],
      });
      if (allowance < amountInBig) {
        setStep('approving');
        const approveHash = await walletClient.writeContract({
          address: tokenInMeta.address, abi: erc20Abi, functionName: 'approve',
          args: [PEACH_ROUTER_V2, amountInBig], account,
          maxFeePerGas: parseUnits('20', 9), // Arc minimum 20 gwei
        });
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
        // Approvals take time: if the prepared swap is about to expire, refresh and confirm again.
        if (peachSecsLeft(peach) < PEACH_MIN_SECS_LEFT) { await refreshPeach(); return; }
      }

      setStep('swapping');
      const swapHash = await walletClient.sendTransaction({
        to: peach.tx.to, data: peach.tx.data, value: BigInt(0), account, chain: arc,
        maxFeePerGas: parseUnits('20', 9), // Arc minimum 20 gwei
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: swapHash });
      if (receipt.status !== 'success') throw new Error('The swap transaction failed on chain. No funds were swapped.');
      setTxHash(swapHash);
      setStep('success');
    } catch (err: unknown) {
      const msg = (err as Error)?.message ?? 'Swap failed.';
      setErrMsg(msg.includes('User rejected') || msg.includes('user rejected') ? 'Transaction rejected in wallet.' : msg);
      setStep('error');
    }
  };

  // ── Execute Swap ────────────────────────────────────────────────────────────
  const handleSwap = async () => {
    if (route === 'peach' && peach) { await handlePeachSwap(); return; }
    if (!quote || !walletProvider?.request || !walletAddress) return;
    setErrMsg(null); setNotice(null);

    try {
      // 1. Ensure wallet is on Arc Mainnet
      if (!isOnArc) {
        setStep('swapping');
        const result = await switchToArcMainnet();
        if (!result.ok) { setErrMsg(result.error ?? 'Could not switch to Arc Mainnet.'); setStep('error'); return; }
      }

      // 2. Get unsigned tx envelope from server
      setStep('swapping');
      const execRes = await fetch('/api/swap/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromToken: tokenIn, toToken: tokenOut,
          amount: amountIn,
          minAmountOut: quote.minAmountOut,
          fee: quote.fee,
          userAddress: walletAddress,
          outDecimals: quote.outDecimals,
        }),
      });
      const env = await execRes.json();
      if (!execRes.ok) { if (fallbackToPeach(env.error ?? 'execute failed')) return; setErrMsg(env.error ?? `Execute failed (${execRes.status}).`); setStep('error'); return; }

      const account = walletAddress as Hex;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const walletClient = createWalletClient({ chain: arc, transport: custom(walletProvider as any), account });
      const publicClient = createPublicClient({ chain: arc, transport: http(ARC_RPC) }); // arc-studio-allow-onchain-literal

      // 3. Check allowance → approve if needed
      const amountInBig = BigInt(quote.amountIn);
      const allowance = await publicClient.readContract({
        address: quote.tokenInAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, ROUTER],
      });

      if (allowance < amountInBig) {
        setStep('approving');
        const approveHash = await walletClient.writeContract({
          address: quote.tokenInAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [ROUTER, amountInBig],
          account,
          maxFeePerGas: parseUnits('20', 9), // Arc minimum 20 gwei
        });
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
        setStep('swapping');
      }

      // 4. Execute swap on Arc via SwapRouter02
      //    With a platform fee: multicall([exactInputSingle → router, sweepTokenWithFee → user + fee wallet])
      //    Without: direct exactInputSingle to the user.
      const feeBips = Number(env.feeBips ?? 0);
      const feeRecipient = env.feeRecipient as Hex | null;
      const useFee = feeBips > 0 && !!feeRecipient && quote.platformFeeBips === feeBips;

      const swapHash = useFee
        ? await walletClient.writeContract({
            address: ROUTER,
            abi: ROUTER_FEE_ABI,
            functionName: 'multicall',
            args: [
              BigInt(env.deadline),
              encodeFeeSwapCalls({
                tokenIn:      quote.tokenInAddress,
                tokenOut:     quote.tokenOutAddress,
                poolFee:      quote.fee,
                amountIn:     amountInBig,
                minAmountOut: BigInt(quote.minAmountOut),
                user:         account,
                feeBips,
                feeRecipient: feeRecipient as Hex,
              }),
            ],
            account,
            dataSuffix: ATTRIBUTION_SUFFIX,
            maxFeePerGas: parseUnits('20', 9), // Arc minimum 20 gwei
          })
        : await walletClient.writeContract({
            address: ROUTER,
            abi: ROUTER_ABI,
            functionName: 'exactInputSingle',
            args: [{
              tokenIn:           quote.tokenInAddress,
              tokenOut:          quote.tokenOutAddress,
              fee:               quote.fee,
              recipient:         account,
              amountIn:          amountInBig,
              amountOutMinimum:  BigInt(quote.minAmountOut),
              sqrtPriceLimitX96: BigInt(0),
            }],
            account,
            dataSuffix: ATTRIBUTION_SUFFIX,
            maxFeePerGas: parseUnits('20', 9), // Arc minimum 20 gwei
          });

      await publicClient.waitForTransactionReceipt({ hash: swapHash });
      setTxHash(swapHash);
      setStep('success');
    } catch (err: unknown) {
      const msg = (err as Error)?.message ?? 'Swap failed.';
      if (fallbackToPeach(msg)) return;
      setErrMsg(
        msg.includes('User rejected') || msg.includes('user rejected')
          ? 'Transaction rejected in wallet.'
          : msg,
      );
      setStep('error');
    }
  };

  // If Uniswap fails (not a wallet rejection) and a fresh Peach route exists, switch to it and ask again.
  const fallbackToPeach = (raw: string): boolean => {
    const rejected = /user rejected|rejected the request|denied/i.test(raw);
    if (rejected || route !== 'uniswap' || !peach || peachSecsLeft(peach) < PEACH_MIN_SECS_LEFT) return false;
    setRoute('peach');
    setErrMsg(null);
    setNotice('The Uniswap swap did not go through. Peach is selected now. Review it and confirm if you want to try it.');
    setStep('quoted');
    return true;
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <PageLayout brandSide="left" swapMode={mode}>
    <div className="bg-[#F1F0FF] px-4 py-2.5 lg:py-3 pb-28 lg:pb-3 relative overflow-hidden" suppressHydrationWarning>
      <div className="mx-auto flex max-w-md flex-col gap-2.5">

        {/* Swap / Bridge toggle with decorative shapes alongside the labels */}
        <div className="relative flex rounded-2xl bg-white p-1 shadow-sm">
          {/* Shapes float in the top-right corner of the toggle bar */}
          <div className="pointer-events-none absolute -top-4 -right-2 w-10 h-10 rounded-full bg-[#4DA3FF] opacity-10" />
          <div className="pointer-events-none absolute -top-2 right-7 w-3 h-3 rotate-45 bg-[#FFB347] opacity-25" />
          <div className="pointer-events-none absolute -top-6 right-16 w-6 h-6 rounded-full border-2 border-[#6D5DF6] opacity-20" />
          <button
            onClick={() => setMode('swap')}
            className={`flex-1 rounded-xl py-2.5 text-sm font-semibold transition-colors ${
              mode === 'swap'
                ? 'bg-[#6D5DF6] text-white shadow-sm'
                : 'text-[#5A6178] hover:text-[#111827]'
            }`}
          >
            Swap
          </button>
          <button
            onClick={() => setMode('bridge')}
            className={`flex-1 rounded-xl py-2.5 text-sm font-semibold transition-colors ${
              mode === 'bridge'
                ? 'bg-[#6D5DF6] text-white shadow-sm'
                : 'text-[#5A6178] hover:text-[#111827]'
            }`}
          >
            Bridge
          </button>
        </div>

        {/* Bridge panel — mounts when mode === 'bridge', DEX below is unchanged */}
        {mode === 'bridge' && <BridgePanel />}

        {/* ── DEX section — only rendered in swap mode, completely unchanged ── */}
        {mode === 'swap' && <>

        {/* Success screen */}
        {step === 'success' && (
          <div className="rounded-3xl bg-white p-6 shadow-sm text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50">
              <CheckCircle2 className="h-7 w-7 text-green-500" />
            </div>
            <p className="text-lg font-semibold text-[#111827]">Swap complete</p>
            {txHash && (
              <div className="rounded-2xl bg-[#F6F5FF] px-4 py-3 text-xs font-mono text-[#5A6178] break-all">
                {txHash}
              </div>
            )}
            <div className="flex gap-3">
              {txHash && (
                <>
                  <a
                    href={`https://explorer.arc.io/tx/${txHash}`}
                    target="_blank" rel="noreferrer"
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#EDEBFF] px-4 py-3 text-sm font-semibold text-[#6D5DF6]"
                  >
                    <ExternalLink className="h-4 w-4" /> View on Explorer
                  </a>
                  <button
                    onClick={async () => { await navigator.clipboard.writeText(txHash); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#E7E5F6] px-4 py-3 text-sm font-semibold text-[#1C1C1E]"
                  >
                    <Copy className="h-4 w-4" /> {copied ? 'Copied' : 'Copy hash'}
                  </button>
                </>
              )}
            </div>
            <button onClick={handleReset} className="w-full rounded-2xl bg-[#6D5DF6] py-3.5 text-sm font-semibold text-white">
              New Swap
            </button>
          </div>
        )}

        {/* Main swap card */}
        {step !== 'success' && (
          <div className="rounded-3xl bg-white p-2.5 lg:p-3 shadow-sm">

            {/* Quick amount: 25 / 50 / 75% of the available balance */}
            {isConnected && balanceInRaw !== null && balanceInRaw > BigInt(0) && (
              <div className="mb-1.5 grid grid-cols-3 gap-1.5">
                {[25, 50, 75].map(p => (
                  <button
                    key={p}
                    type="button"
                    disabled={busy}
                    onClick={() => fillPercent(p)}
                    className="rounded-lg bg-[#F2F3F5] py-0.5 text-xs font-semibold text-[#6D5DF6] transition-colors hover:bg-[#EDEBFF] disabled:opacity-40"
                  >
                    {p}%
                  </button>
                ))}
              </div>
            )}

            {/* You Pay */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[#5A6178]">You Pay</span>
                {isConnected && balanceIn !== null && (
                  <button
                    className="text-xs text-[#6D5DF6] font-semibold"
                    onClick={() => setAmountIn(balanceIn.replace(/,/g, ''))}
                  >
                    Balance: {balanceIn} · Max
                  </button>
                )}
              </div>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={amountIn}
                disabled={busy}
                onChange={e => {
                  const v = e.target.value.replace(/[^0-9.]/g, '');
                  if (v === '' || /^\d*\.?\d*$/.test(v)) {
                    setAmountIn(v);
                    clearQuotes();
                    if (step === 'quoted') setStep('idle');
                  }
                }}
                className="w-full bg-transparent text-2xl font-bold tabular-nums text-[#111827] outline-none placeholder:text-[#D1D5DB] disabled:opacity-50"
                style={{ letterSpacing: '-0.02em' }}
              />
              <TokenDropdown value={tokenIn} onChange={v => { setTokenIn(v); clearQuotes(); setStep('idle'); }} exclude={tokenOut} disabled={busy} />
            </div>

            {/* Flip arrow — overlaps the gap between the two boxes to save height */}
            <div className="relative z-10 -my-1.5 flex justify-center">
              <button
                onClick={handleFlip}
                disabled={busy}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F1F0FF] text-[#6D5DF6] ring-4 ring-white transition-colors hover:bg-[#EDEBFF] disabled:opacity-40"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </div>

            {/* You Receive */}
            <div className="space-y-1">
              <span className="text-sm font-medium text-[#5A6178]">You Receive</span>
              <div className="text-2xl font-bold tabular-nums text-[#111827]" style={{ letterSpacing: '-0.02em' }}>
                {sel ? fmt(sel.net, sel.decimals) : '0.00'}
              </div>
              <TokenDropdown value={tokenOut} onChange={v => { setTokenOut(v); clearQuotes(); setStep('idle'); }} exclude={tokenIn} disabled={busy} />
            </div>

            {/* Quote details */}
            {sel && (
              <div className="mt-1.5 rounded-xl bg-[#F9FAFB] px-2.5 py-1.5 space-y-0.5 text-[11px] leading-tight text-[#5A6178]">
                {quote && peach && (
                  <div className="grid grid-cols-2 gap-1.5 pb-0.5">
                    {([
                      { key: 'uniswap' as const, label: 'Uniswap V3', net: quote.netAmountOut },
                      { key: 'peach' as const,   label: 'Peach',      net: peach.netOut },
                    ]).map(r => (
                      <button
                        key={r.key}
                        type="button"
                        disabled={busy}
                        onClick={() => { setRoute(r.key); setNotice(null); }}
                        className={`rounded-lg border px-2 py-1 text-left leading-tight transition-colors disabled:opacity-60 ${
                          route === r.key
                            ? r.key === 'peach'
                              ? 'border-[#F7B28A] bg-gradient-to-br from-[#FFF4EC] via-[#FFE6D6] to-[#FFD3B8]'
                              : 'border-[#6D5DF6] bg-[#EDEBFF]'
                            : 'border-[#E7E5F6] bg-white'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-[#111827]">{r.label}</span>
                          {r.key === 'peach'
                            ? bestRoute === 'peach' && <span className="font-semibold text-green-600">Best price</span>
                            : <span className="font-semibold text-[#6D5DF6]">Low gas</span>}
                        </span>
                        <span className="flex items-baseline justify-between gap-1">
                          <span className="font-semibold tabular-nums text-[#111827]">{fmt(r.net, tokenOutMeta.decimals)} {tokenOut}</span>
                          <span className="text-[10px] font-normal tabular-nums text-[#8A90A8]" title="Estimated network fee">
                            fee ~{fmtFee(r.key === 'peach' ? fees.peachUsdc : fees.uniswapUsdc)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {quote && peach && route === 'peach' && (
                  <p className="text-[#B45309]">
                    Peach uses more network gas (about {fmtFee(fees.peachUsdc)} USDC, against about {fmtFee(fees.uniswapUsdc)} on Uniswap{gas?.live ? ', at the current gas price' : ''}).
                  </p>
                )}
                {sel.feeBips > 0 && (
                  <div className="flex justify-between gap-3">
                    <span>Platform fee ({(sel.feeBips / 100).toFixed(2)}%)</span>
                    <span className="font-semibold text-[#111827]">{fmt(sel.fee, sel.decimals)} {tokenOut}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span>Min. received (0.5% slippage)</span>
                  <span className="font-semibold text-[#111827]">{fmt(sel.min, sel.decimals)} {tokenOut}</span>
                </div>
                {!(quote && peach) && (
                  <div className="flex justify-between gap-3">
                    <span>Route</span>
                    <span className="font-semibold text-[#111827]">{sel.label}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Error */}
        {step === 'error' && errMsg && (
          <div className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p>{errMsg}</p>
              <button onClick={handleReset} className="mt-1 font-semibold underline">Try again</button>
            </div>
          </div>
        )}

        {/* Notice (e.g. prices refreshed — confirm again) */}
        {notice && step !== 'success' && (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">{notice}</div>
        )}

        {/* Network warning */}
        {isConnected && !isOnArc && step !== 'success' && (
          <div className="flex items-center justify-between rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <span>Switch to Arc Mainnet to swap</span>
            <button onClick={() => switchToArcMainnet()} className="ml-3 shrink-0 font-semibold underline">Switch</button>
          </div>
        )}

        {/* CTA */}
        {step !== 'success' && (
          <div className="space-y-1.5">
            {!isConnected ? (
              <button
                onClick={() => connectWallet()}
                className="w-full rounded-3xl bg-[#6D5DF6] py-4 text-base font-semibold text-white shadow-sm"
              >
                Connect Wallet
              </button>
            ) : !sel ? (
              <button
                onClick={handleGetQuote}
                disabled={!amountIn || parseFloat(amountIn) <= 0 || tokenIn === tokenOut || step === 'quoting'}
                className="flex w-full items-center justify-center gap-2 rounded-3xl bg-[#6D5DF6] py-4 text-base font-semibold text-white shadow-sm disabled:opacity-40"
              >
                {step === 'quoting' ? <><Loader2 className="h-4 w-4 animate-spin" /> Getting quote…</> : 'Get Quote'}
              </button>
            ) : (
              <>
                <button
                  onClick={handleSwap}
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-3xl bg-[#6D5DF6] py-4 text-base font-semibold text-white shadow-sm disabled:opacity-40"
                >
                  {step === 'approving' ? <><Loader2 className="h-4 w-4 animate-spin" /> Approving…</>
                   : step === 'swapping' ? <><Loader2 className="h-4 w-4 animate-spin" /> Swapping…</>
                   : `Swap ${amountIn} ${tokenIn} → ${tokenOut}${route === 'peach' && peach ? ' · Peach' : ''}`}
                </button>
                {!busy && (
                  <button onClick={() => { clearQuotes(); setStep('idle'); }} className="w-full text-center text-sm text-[#5A6178] underline">
                    Edit / get new quote
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Info */}
        {step !== 'success' && (
          <p className="text-center text-xs text-[#8A90A8]">
            Swaps execute on Arc Mainnet via Uniswap V3 or Peach. Real funds — transactions are irreversible.
          </p>
        )}

        </>} {/* end mode === 'swap' */}

      </div>
    </div>
    </PageLayout>
  );
}
