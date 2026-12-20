"use client";

/**
 * BridgePanel — CCTP V2 USDC bridge using Circle App Kit
 * Uses @circle-fin/app-kit + @circle-fin/adapter-viem-v2
 * No KIT_KEY required for bridge operations.
 * Supported chains sourced from Circle/Arc official documentation (2026-09-22).
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowDown, ChevronDown, CheckCircle2, ExternalLink,
  Copy, AlertCircle, Loader2, RefreshCw, Zap,
} from 'lucide-react';
import { AppKit } from '@circle-fin/app-kit';
import { getBridgeFeeConfig, bridgeFee, maxAfterFee, toMicro, fromMicro } from '@/lib/bridgeFee';
import { createViemAdapterFromProvider } from '@circle-fin/adapter-viem-v2';
import type { EIP1193Provider } from 'viem';
import { useWallet } from '@/context/WalletContext';

// ─── Verified chain config ─────────────────────────────────────────────────
// Chain strings from Circle App Kit BridgeChain enum (v1.15.2)
// Chain IDs from Circle/Arc official docs
// Explorer URLs from Circle/Arc official docs
// Chain strings match BridgeChain enum values exactly (verified from @circle-fin/app-kit v1.15.2)
const BRIDGE_CHAINS = [
  { label: 'Arc Mainnet', chain: 'Arc',       chainId: 5042,  explorer: 'https://explorer.arc.io',            logo: '/branding/arc.png'       },
  { label: 'Ethereum',   chain: 'Ethereum',   chainId: 1,     explorer: 'https://etherscan.io',               logo: '/branding/ethereum.png'  },
  { label: 'Base',       chain: 'Base',       chainId: 8453,  explorer: 'https://basescan.org',               logo: '/branding/base.png'      },
  { label: 'Arbitrum',   chain: 'Arbitrum',   chainId: 42161, explorer: 'https://arbiscan.io',                logo: '/branding/arbitrum.png'  },
  { label: 'Optimism',   chain: 'Optimism',   chainId: 10,    explorer: 'https://optimistic.etherscan.io',    logo: '/branding/optimism.png'  },
  { label: 'Polygon',    chain: 'Polygon',    chainId: 137,   explorer: 'https://polygonscan.com',            logo: '/branding/polygon.png'   },
  { label: 'Avalanche',  chain: 'Avalanche',  chainId: 43114, explorer: 'https://snowtrace.io',               logo: '/branding/avalanche.png' },
] as const;

type ChainKey = typeof BRIDGE_CHAINS[number]['chain'];

// ─── Step types ────────────────────────────────────────────────────────────
type BridgeStep = 'approve' | 'burn' | 'fetchAttestation' | 'mint';
type StepState  = 'pending' | 'active' | 'success' | 'error';

interface StepStatus {
  name: BridgeStep;
  state: StepState;
  txHash?: string;
  explorerUrl?: string;
}

type UiStep = 'idle' | 'bridging' | 'success' | 'error';

// ─── AppKit singleton ──────────────────────────────────────────────────────
let _kit: AppKit | null = null;
function getKit() {
  if (!_kit) _kit = new AppKit();
  return _kit;
}

// ─── Chain dropdown ────────────────────────────────────────────────────────
function ChainDropdown({
  value, onChange, exclude, disabled, label,
}: {
  value: ChainKey;
  onChange: (c: ChainKey) => void;
  exclude?: ChainKey;
  disabled?: boolean;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const options  = BRIDGE_CHAINS.filter(c => c.chain !== exclude);
  const selected = BRIDGE_CHAINS.find(c => c.chain === value)!;

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="space-y-1">
      <span className="text-sm font-medium text-[#5A6178]">{label}</span>
      <div className="relative" ref={ref}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(o => !o)}
          className="flex w-full items-center justify-between rounded-2xl bg-[#F2F3F5] px-3 py-2 text-sm font-semibold text-[#1C1C1E] transition-colors hover:bg-[#E8E9EC] disabled:opacity-50"
        >
          <span className="flex items-center gap-2.5">
            <img src={selected.logo} alt={selected.label} className="h-6 w-6 rounded-full object-cover bg-[#EDEBFF]" />
            {selected.label}
          </span>
          <ChevronDown className={`h-4 w-4 text-[#5A6178] transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-black/5">
            {options.map(c => (
              <button
                key={c.chain}
                type="button"
                onClick={() => { onChange(c.chain as ChainKey); setOpen(false); }}
                className={`flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm font-semibold transition-colors hover:bg-[#F6F5FF] ${value === c.chain ? 'text-[#6D5DF6]' : 'text-[#1C1C1E]'}`}
              >
                <img src={c.logo} alt={c.label} className="h-6 w-6 rounded-full object-cover bg-[#EDEBFF] shrink-0" />
                {c.label}
                {value === c.chain && <CheckCircle2 className="ml-auto h-4 w-4 text-[#6D5DF6]" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Step progress indicator ───────────────────────────────────────────────
const STEP_LABELS: Record<BridgeStep, string> = {
  approve:          'Approve USDC',
  burn:             'Burn on source',
  fetchAttestation: 'Awaiting attestation',
  mint:             'Mint on destination',
};

function StepRow({ step, destExplorer, srcExplorer }: { step: StepStatus; destExplorer: string; srcExplorer: string }) {
  const explorer = step.name === 'mint' ? destExplorer : srcExplorer;
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#E7E5F6] bg-white">
        {step.state === 'success' && <CheckCircle2 className="h-4 w-4 text-green-500" />}
        {step.state === 'active'  && <Loader2 className="h-4 w-4 animate-spin text-[#6D5DF6]" />}
        {step.state === 'error'   && <AlertCircle className="h-4 w-4 text-red-500" />}
        {step.state === 'pending' && <div className="h-2 w-2 rounded-full bg-[#D1D5DB]" />}
      </div>
      <div className="flex-1">
        <p className={`text-sm font-semibold ${step.state === 'pending' ? 'text-[#8A90A8]' : 'text-[#111827]'}`}>
          {STEP_LABELS[step.name]}
        </p>
        {step.txHash && (
          <a
            href={`${explorer}/tx/${step.txHash}`}
            target="_blank" rel="noreferrer"
            className="flex items-center gap-1 text-xs text-[#6D5DF6] hover:underline"
          >
            {step.txHash.slice(0, 10)}…{step.txHash.slice(-6)}
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
        {step.name === 'fetchAttestation' && step.state === 'active' && (
          <p className="text-xs text-[#8A90A8]">Circle CCTP ~8-20 seconds</p>
        )}
      </div>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────
export default function BridgePanel() {
  const { walletProvider, walletAddress, isConnected, connectWallet, switchToArcMainnet, chainId, refreshChain } = useWallet();

  const [srcChain,  setSrcChain]  = useState<ChainKey>('Arc');
  const [dstChain,  setDstChain]  = useState<ChainKey>('Base');
  const [amount,    setAmount]    = useState('');
  const [uiStep,    setUiStep]    = useState<UiStep>('idle');
  const [steps,     setSteps]     = useState<StepStatus[]>([]);
  const [errMsg,    setErrMsg]    = useState<string | null>(null);
  const [copied,    setCopied]    = useState(false);
  const [usdcBalance, setUsdcBalance] = useState<string | null>(null);

  // Track whether wallet is on the selected source chain
  const srcConfig  = BRIDGE_CHAINS.find(c => c.chain === srcChain)!;
  const dstConfig  = BRIDGE_CHAINS.find(c => c.chain === dstChain)!;
  const hexSrcId   = '0x' + srcConfig.chainId.toString(16);
  const isOnSrc    = chainId && (
    chainId === String(srcConfig.chainId) ||
    chainId.toLowerCase() === hexSrcId.toLowerCase()
  );
  const busy = uiStep === 'bridging';

  // Platform fee (absolute USDC, added on top of the amount)
  const feeCfg = getBridgeFeeConfig();
  const feeStr = feeCfg ? bridgeFee(amount, feeCfg.bips) : '0.000000';
  const hasFee = !!feeCfg && toMicro(feeStr) > BigInt(0);
  const totalDebit = hasFee ? fromMicro(toMicro(amount) + toMicro(feeStr)) : null;
  const overBalance =
    hasFee && usdcBalance !== null && srcChain === 'Arc' && toMicro(amount) + toMicro(feeStr) > toMicro(usdcBalance);

  // Fetch USDC balance on source chain (Arc only — other chains not supported via this RPC)
  const fetchBalance = useCallback(async () => {
    if (!walletAddress || !isConnected) { setUsdcBalance(null); return; }
    if (srcChain !== 'Arc') { setUsdcBalance(null); return; }
    try {
      const ARC_USDC = '0x3600000000000000000000000000000000000000';
      const data = '0x70a08231' + walletAddress.replace('0x', '').padStart(64, '0');
      const res = await fetch('https://rpc.mainnet.arc.io', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: ARC_USDC, data }, 'latest'] }),
      });
      const json = await res.json();
      if (json.result && json.result !== '0x') {
        const raw = BigInt(json.result);
        const formatted = (Number(raw) / 1e6).toFixed(2);
        setUsdcBalance(formatted);
      } else {
        setUsdcBalance('0.00');
      }
    } catch { setUsdcBalance(null); }
  }, [walletAddress, isConnected, srcChain]);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Reset steps when chains change
  useEffect(() => {
    setSteps([]);
    setErrMsg(null);
    if (uiStep !== 'success') setUiStep('idle');
  }, [srcChain, dstChain]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFlip = () => {
    setSrcChain(dstChain);
    setDstChain(srcChain);
  };

  const handleReset = () => {
    setUiStep('idle');
    setSteps([]);
    setErrMsg(null);
    setAmount('');
  };

  // Switch wallet to source chain using EIP-3326/EIP-3085, then refresh chainId in context
  const switchToSrcChain = async (): Promise<boolean> => {
    if (!walletProvider?.request) return false;
    try {
      await walletProvider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: hexSrcId }],
      });
      await refreshChain();
      return true;
    } catch (switchErr: unknown) {
      if ((switchErr as { code?: number })?.code === 4902) {
        try {
          await walletProvider.request({
            method: 'wallet_addEthereumChain',
            params: [{
              chainId: hexSrcId,
              chainName: srcConfig.label,
              nativeCurrency: srcChain === 'Arc'
                ? { name: 'USDC', symbol: 'USDC', decimals: 18 }
                : { name: 'ETH',  symbol: 'ETH',  decimals: 18 },
              rpcUrls: srcChain === 'Arc'
                ? ['https://rpc.mainnet.arc.io'] // arc-studio-allow-onchain-literal
                : [],
              blockExplorerUrls: [srcConfig.explorer],
            }],
          });
          await refreshChain();
          return true;
        } catch { return false; }
      }
      return false;
    }
  };

  const handleBridge = async () => {
    if (!walletProvider?.request || !walletAddress || !amount || parseFloat(amount) <= 0) return;

    const parsedAmt = parseFloat(amount);
    if (isNaN(parsedAmt) || parsedAmt <= 0) {
      setErrMsg('Enter a valid amount greater than 0.');
      return;
    }
    if (srcChain === dstChain) {
      setErrMsg('Source and destination chains must be different.');
      return;
    }

    setUiStep('bridging');
    setErrMsg(null);

    // Init steps
    const initialSteps: StepStatus[] = [
      { name: 'approve',          state: 'pending' },
      { name: 'burn',             state: 'pending' },
      { name: 'fetchAttestation', state: 'pending' },
      { name: 'mint',             state: 'pending' },
    ];
    setSteps(initialSteps);

    const updateStep = (name: BridgeStep, patch: Partial<StepStatus>) => {
      setSteps(prev => prev.map(s => s.name === name ? { ...s, ...patch } : s));
    };

    try {
      // Switch wallet to source chain first
      if (!isOnSrc) {
        const switched = await switchToSrcChain();
        if (!switched) {
          setErrMsg(`Please switch your wallet to ${srcConfig.label} and try again.`);
          setUiStep('error');
          return;
        }
      }

      // Create viem adapter from EIP-1193 provider
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const adapter = await createViemAdapterFromProvider({ provider: walletProvider as any as EIP1193Provider });
      const kit     = getKit();

      // Mark approve as active
      updateStep('approve', { state: 'active' });

      const result = await kit.bridge({
        from: { adapter, chain: srcChain },
        to:   { adapter, chain: dstChain },
        amount: amount,
        // Platform fee: added on top of the amount, paid in USDC on the source chain
        ...(feeCfg && hasFee
          ? { config: { customFee: { value: feeStr, recipientAddress: feeCfg.recipient } } }
          : {}),
        // Forwarding service not used — user signs the mint tx themselves
      });

      // Parse step results from SDK response
      if (result.steps) {
        for (const s of result.steps) {
          const name = s.name as BridgeStep;
          updateStep(name, {
            state:       s.state === 'success' ? 'success' : s.state === 'error' ? 'error' : 'pending',
            txHash:      (s as { txHash?: string }).txHash,
            explorerUrl: (s as { explorerUrl?: string }).explorerUrl,
          });
        }
      }

      if (result.state === 'success') {
        // Mark all remaining pending steps as success (forwarding may skip some)
        setSteps(prev => prev.map(s => s.state === 'pending' || s.state === 'active' ? { ...s, state: 'success' } : s));
        setUiStep('success');
      } else {
        throw new Error(`Bridge ended in state: ${result.state}`);
      }

    } catch (err: unknown) {
      const msg = (err as Error)?.message ?? 'Bridge failed.';
      const friendly =
        msg.includes('User rejected') || msg.includes('user rejected')
          ? 'Transaction rejected in wallet.'
          : msg.includes('insufficient')
          ? 'Insufficient USDC balance or gas.'
          : msg.includes('route') || msg.includes('chain')
          ? `Route not supported: ${srcConfig.label} → ${dstConfig.label}. Try a different chain pair.`
          : msg;
      setErrMsg(friendly);
      // Mark the active step as errored
      setSteps(prev => prev.map(s => s.state === 'active' ? { ...s, state: 'error' } : s));
      setUiStep('error');
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────
  const srcTxHash = steps.find(s => s.name === 'burn')?.txHash;
  const dstTxHash = steps.find(s => s.name === 'mint')?.txHash;

  // Success screen
  if (uiStep === 'success') {
    return (
      <div className="space-y-4">
        <div className="rounded-3xl bg-white p-6 shadow-sm text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50">
            <CheckCircle2 className="h-7 w-7 text-green-500" />
          </div>
          <p className="text-lg font-semibold text-[#111827]">Bridge complete</p>
          <p className="text-sm text-[#5A6178]">
            {amount} USDC · {srcConfig.label} → {dstConfig.label}
          </p>

          {/* Step summary */}
          <div className="rounded-2xl bg-[#F9FAFB] p-4 space-y-3 text-left">
            {steps.map(s => (
              <StepRow key={s.name} step={s} srcExplorer={srcConfig.explorer} destExplorer={dstConfig.explorer} />
            ))}
          </div>

          {/* Tx links */}
          <div className="flex gap-3">
            {srcTxHash && (
              <a
                href={`${srcConfig.explorer}/tx/${srcTxHash}`}
                target="_blank" rel="noreferrer"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#EDEBFF] px-3 py-3 text-xs font-semibold text-[#6D5DF6]"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Source tx
              </a>
            )}
            {dstTxHash && (
              <a
                href={`${dstConfig.explorer}/tx/${dstTxHash}`}
                target="_blank" rel="noreferrer"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#EDEBFF] px-3 py-3 text-xs font-semibold text-[#6D5DF6]"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Dest tx
              </a>
            )}
            {srcTxHash && (
              <button
                onClick={async () => { await navigator.clipboard.writeText(srcTxHash); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#E7E5F6] px-3 py-3 text-xs font-semibold text-[#1C1C1E]"
              >
                <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy hash'}
              </button>
            )}
          </div>
          <button onClick={handleReset} className="w-full rounded-2xl bg-[#6D5DF6] py-3.5 text-sm font-semibold text-white">
            New Bridge
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Main card */}
      <div className="rounded-3xl bg-white p-2.5 lg:p-3 shadow-sm space-y-1">

        {/* Chain selectors */}
        <ChainDropdown label="From" value={srcChain} onChange={v => { setSrcChain(v); }} exclude={dstChain} disabled={busy} />

        {/* Switch Network — compact inline button, only shown when on wrong chain */}
        {isConnected && !isOnSrc && uiStep !== 'bridging' && (
          <button
            onClick={switchToSrcChain}
            className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 hover:bg-amber-100 transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 shrink-0" />
              Wrong network — switch to {srcConfig.label}
            </span>
            <span className="shrink-0 rounded-lg bg-[#6D5DF6] px-2.5 py-1 text-[11px] font-semibold text-white">Switch</span>
          </button>
        )}

        {/* Amount input */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#5A6178]">You Send</span>
            {isConnected && usdcBalance !== null && (
              <button
                className="text-xs font-semibold text-[#6D5DF6]"
                onClick={() => setAmount(feeCfg ? maxAfterFee(usdcBalance, feeCfg.bips) : usdcBalance)}
                disabled={busy}
              >
                Balance: {usdcBalance} USDC · Max
              </button>
            )}
          </div>
          <input
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            disabled={busy}
            onChange={e => {
              const v = e.target.value.replace(/[^0-9.]/g, '');
              if (v === '' || /^\d*\.?\d*$/.test(v)) setAmount(v);
            }}
            className="w-full bg-transparent text-2xl font-bold tabular-nums text-[#111827] outline-none placeholder:text-[#D1D5DB] disabled:opacity-50"
            style={{ letterSpacing: '-0.02em' }}
          />
        </div>

        {/* Flip button — overlaps the gap between the two boxes to save height */}
        <div className="relative z-10 -my-1 flex justify-center">
          <button
            onClick={handleFlip}
            disabled={busy}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F1F0FF] text-[#6D5DF6] ring-4 ring-white transition-colors hover:bg-[#EDEBFF] disabled:opacity-40"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>

        <ChainDropdown label="To" value={dstChain} onChange={v => setDstChain(v)} exclude={srcChain} disabled={busy} />

        {/* Amount received estimate */}
        <div className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-[#5A6178]">You Receive (est.)</span>
            <span className="text-[11px] text-[#8A90A8]">USDC · 1:1 minus CCTP fees · ~8-20s</span>
          </div>
          <div className="text-2xl font-bold tabular-nums text-[#111827]" style={{ letterSpacing: '-0.02em' }}>
            {amount && parseFloat(amount) > 0 ? parseFloat(amount).toFixed(2) : '0.00'}
          </div>
          {hasFee && feeCfg && (
            <div className="mt-1 space-y-0.5 rounded-xl bg-[#F9FAFB] px-3 py-1.5 text-[11px] leading-tight text-[#5A6178]">
              <div className="flex justify-between gap-3">
                <span>Platform fee ({(feeCfg.bips / 100).toFixed(2)}%, on top)</span>
                <span className="font-semibold text-[#111827]">{feeStr} USDC</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Total from your wallet</span>
                <span className="font-semibold text-[#111827]">{totalDebit} USDC</span>
              </div>
            </div>
          )}
          {overBalance && (
            <p className="text-xs font-semibold text-red-600">Amount plus fee is more than your balance. Use Max.</p>
          )}
        </div>



        {/* In-progress step tracker */}
        {steps.length > 0 && uiStep === 'bridging' && (
          <div className="rounded-2xl bg-[#F9FAFB] p-4 space-y-3">
            {steps.map(s => (
              <StepRow key={s.name} step={s} srcExplorer={srcConfig.explorer} destExplorer={dstConfig.explorer} />
            ))}
          </div>
        )}
      </div>

      {/* Error */}
      {uiStep === 'error' && errMsg && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <p>{errMsg}</p>
            <button onClick={handleReset} className="mt-1 font-semibold underline">Try again</button>
          </div>
        </div>
      )}

      {/* CTA */}
      <div className="space-y-2">
        {!isConnected ? (
            <button
              onClick={() => connectWallet()}
              className="w-full rounded-2xl bg-[#6D5DF6] py-3 text-sm font-semibold text-white shadow-sm"
            >
              Connect Wallet
            </button>
          ) : uiStep === 'bridging' ? (
            <button disabled className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#6D5DF6] py-3 text-sm font-semibold text-white shadow-sm opacity-70">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> Bridging…
            </button>
          ) : (
            <button
              onClick={handleBridge}
              disabled={!amount || parseFloat(amount) <= 0 || srcChain === dstChain || !!overBalance}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#6D5DF6] py-3 text-sm font-semibold text-white shadow-sm disabled:opacity-40 overflow-hidden"
            >
              <RefreshCw className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {amount && parseFloat(amount) > 0
                  ? `Bridge ${amount} USDC`
                  : 'Bridge USDC'}
              </span>
              <span className="shrink-0 text-white/70 text-xs hidden sm:inline">
                {srcConfig.label} → {dstConfig.label}
              </span>
            </button>
          )}
        </div>

      {/* Footer */}
      <p className="text-center text-[11px] text-[#8A90A8]">
        Powered by Circle CCTP V2. Real funds — transactions are irreversible.
      </p>
    </div>
  );
}
