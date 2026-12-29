"use client";

/**
 * Owner-only helper: make the points contract trust the signing key this website uses for task claims.
 *
 * The contract only accepts task vouchers signed by its "operator". If the website's signer is not that
 * operator, swap and send claims fail. The owner fixes it with one call, setOperator(address), signed in
 * the owner's own wallet. Nothing here can move funds, and anyone else who opens the page can only read.
 */

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { createPublicClient, encodeFunctionData, http, parseAbi, type Hex } from 'viem';
import { useWallet, isArcMainnetChainId } from '@/context/WalletContext';
import { SETTLEX_POINTS_ADDRESS } from '@/hooks/usePoints';

const ARC_RPC = 'https://rpc.mainnet.arc.io'; // arc-studio-allow-onchain-literal
const abi = parseAbi(['function owner() view returns (address)', 'function setOperator(address newOperator)']);
const display = { fontFamily: 'var(--font-display, inherit)' } as const;
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;

interface Health { ok: boolean; signer: string | null; operator?: string; signerMatchesOperator?: boolean; paused?: boolean; problem?: string | null }

async function waitForSuccess(hash: string, maxMs = 90_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const res = await fetch(ARC_RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [hash] }) });
      const json = (await res.json()) as { result?: { status?: string } | null };
      if (json.result) {
        if (json.result.status === '0x1') return;
        throw new Error('The transaction failed on-chain, so nothing was changed.');
      }
    } catch (e) { if (e instanceof Error && e.message.includes('failed on-chain')) throw e; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Still waiting for confirmation. Check the explorer, then reload this page.');
}

export default function OperatorPage() {
  const { walletAddress, isConnected, walletProvider, chainId, connectWallet, switchToArcMainnet } = useWallet();
  const [health, setHealth] = useState<Health | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    try {
      const [h, o] = await Promise.all([
        fetch('/api/tasks/health', { cache: 'no-store' }).then((r) => r.json() as Promise<Health>),
        createPublicClient({ transport: http(ARC_RPC) }).readContract({ address: SETTLEX_POINTS_ADDRESS, abi, functionName: 'owner' }) as Promise<string>,
      ]);
      setHealth(h); setOwner(o);
    } catch { setError('Could not read the contract just now. Please reload in a moment.'); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const signer = health?.signer ?? null;
  const matches = health?.signerMatchesOperator === true;
  const isOwner = same(walletAddress, owner);

  const trust = async () => {
    if (!walletProvider || !walletAddress || !signer) return;
    setBusy(true); setError(null);
    try {
      if (!isArcMainnetChainId(chainId)) {
        const sw = await switchToArcMainnet();
        if (!sw.ok) throw new Error('Please switch your wallet to Arc Mainnet, then try again.');
      }
      const data = encodeFunctionData({ abi, functionName: 'setOperator', args: [signer as Hex] });
      const hash = (await walletProvider.request({
        method: 'eth_sendTransaction',
        params: [{ from: walletAddress, to: SETTLEX_POINTS_ADDRESS, data }],
      })) as string;
      await waitForSuccess(hash);
      setDone(true);
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Something went wrong.';
      setError(/reject|denied|cancel/i.test(msg) ? 'You cancelled it in your wallet. Nothing was changed.' : msg);
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-8">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFE3EE] px-3 py-1 text-[12px] font-semibold text-[#B4236B]"><ShieldCheck size={14} /> Owner tool</span>
      <h1 className="mt-3 text-[28px] font-bold leading-tight text-[#111827]" style={display}>Task signer</h1>
      <p className="mt-1.5 text-[14px] leading-relaxed text-[#5A6178]">
        Swap and send claims need the points contract to trust the key this website signs with. This page checks that and, if needed, lets the contract owner fix it with one confirmation in their wallet.
      </p>

      <div className="mt-5 space-y-3 rounded-[24px] border border-[#E7E5F6] bg-white p-4 shadow-[0_6px_18px_rgba(79,70,229,0.06)]">
        {loading ? <p className="flex items-center gap-2 text-[14px] text-[#5A6178]"><Loader2 className="h-4 w-4 animate-spin" /> Checking the contract…</p> : (
          <dl className="space-y-3 text-[13px]">
            <div><dt className="text-[#5A6178]">The contract trusts</dt><dd className="mt-0.5 break-all font-mono text-[12px] text-[#111827]">{health?.operator ?? 'unknown'}</dd></div>
            <div><dt className="text-[#5A6178]">This website signs with</dt><dd className="mt-0.5 break-all font-mono text-[12px] text-[#111827]">{signer ?? 'not set'}</dd></div>
            <div><dt className="text-[#5A6178]">Contract owner</dt><dd className="mt-0.5 break-all font-mono text-[12px] text-[#111827]">{owner ?? 'unknown'}</dd></div>
          </dl>
        )}
      </div>

      {!loading && (
        <div className="mt-4">
          {matches || done ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#ECFDF5] px-4 py-3 text-[14px] text-[#065F46]" role="status">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> All set. The contract trusts this website's signer, so swap and send claims will work.
            </p>
          ) : !signer ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#FEF2F2] px-4 py-3 text-[14px] text-[#991B1B]"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" /> {health?.problem ?? 'The website has no signing key set.'}</p>
          ) : !isConnected ? (
            <button type="button" onClick={() => void connectWallet()} className="h-12 w-full rounded-2xl bg-[#6D5DF6] text-[15px] font-semibold text-white hover:bg-[#5B4DE0]">Connect the owner wallet</button>
          ) : !isOwner ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#FFF7ED] px-4 py-3 text-[14px] text-[#9A3412]"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" /> The connected wallet is not the contract owner. Switch MetaMask to the owner account ({owner ? short(owner) : '…'}), then reload.</p>
          ) : (
            <>
              <p className="mb-3 rounded-2xl bg-[#F6F5FF] px-4 py-3 text-[13px] leading-relaxed text-[#5A6178]">
                You are about to make the contract trust <span className="break-all font-mono text-[12px] text-[#111827]">{signer}</span> to sign task claims. This changes who can approve swap and send rewards. It cannot move anyone's funds.
              </p>
              <button type="button" onClick={() => void trust()} disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#6D5DF6] text-[15px] font-semibold text-white hover:bg-[#5B4DE0] disabled:opacity-60">
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Waiting for your wallet…</> : "Trust this site's signer"}
              </button>
            </>
          )}
          {error && <p className="mt-3 rounded-2xl bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
