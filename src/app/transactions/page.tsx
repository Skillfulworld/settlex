"use client";

/**
 * Activity page — the connected wallet's decoded history on Arc Mainnet
 * (sends, receives, swaps, bridges, approvals, points) via /api/zerion/transactions.
 *
 * If that route is unavailable (no key, rate limit, upstream error) the page
 * falls back to reading USDC Transfer + check-in events directly from the Arc RPC,
 * so Activity never goes blank. No auth, no Supabase.
 */

import { MonthCard } from '@/components/activity/MonthCard';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search, ReceiptText, Loader2, RefreshCw, ExternalLink,
  ArrowUpRight, ArrowDownLeft, Zap, Repeat2, Link2, ShieldCheck,
} from 'lucide-react';
import PageLayout from '@/components/PageLayout';
import { useWallet } from '@/context/WalletContext';
import Link from 'next/link';

const ARC_RPC = 'https://rpc.mainnet.arc.io';
const ARC_EXPLORER = 'https://explorer.arc.io';
const USDC_ADDRESS = '0x3600000000000000000000000000000000000000';
const SETTLEX_POINTS = '0xaf75c1b6EDeE3Cf03FF1282145dD7878EcFfB7B0';

// ERC-20 Transfer topic: keccak256("Transfer(address,address,uint256)")
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
// SettleXPoints CheckedIn topic: keccak256("CheckedIn(address,uint256,uint256,uint256,uint256,uint256)")
const CHECKIN_TOPIC_KNOWN = '0x2e3a0e5adef96bba61bf1f2960bc6e5a3e1c06f1af1e10b4e98e5be7e8f5b3d9';

interface Tx {
  hash: string;
  type: 'send' | 'receive' | 'checkin';
  amount: string;
  counterpart: string;
  timestamp: number;
  blockNumber: string;
}

/** One row on the page, from either Zerion or the RPC fallback */
type Kind = 'send' | 'receive' | 'swap' | 'bridge' | 'points' | 'approve' | 'other';
interface Row {
  hash: string;
  kind: Kind;
  title: string;
  detail: string;
  amountLabel: string;
  amountDir: 'out' | 'in' | 'none';
  timestamp: number;
  failed: boolean;
}

function legacyToRow(tx: Tx): Row {
  if (tx.type === 'checkin') {
    return { hash: tx.hash, kind: 'points', title: 'Points', detail: 'Daily check-in', amountLabel: '', amountDir: 'none', timestamp: tx.timestamp, failed: false };
  }
  const isSend = tx.type === 'send';
  return {
    hash: tx.hash,
    kind: isSend ? 'send' : 'receive',
    title: isSend ? 'Sent' : 'Received',
    detail: `${isSend ? 'To' : 'From'} ${shortAddr(tx.counterpart)}`,
    amountLabel: `${isSend ? '-' : '+'}${tx.amount} USDC`,
    amountDir: isSend ? 'out' : 'in',
    timestamp: tx.timestamp,
    failed: false,
  };
}

async function rpc(method: string, params: unknown[]) {
  const res = await fetch(ARC_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

function padAddr(addr: string) {
  return '0x' + addr.replace('0x', '').toLowerCase().padStart(64, '0');
}

function shortAddr(addr: string) {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

async function fetchTransactions(wallet: string): Promise<Tx[]> {
  const walletLower = wallet.toLowerCase();

  // Get latest block
  const latestHex: string = await rpc('eth_blockNumber', []);
  const latest = parseInt(latestHex, 16);
  // Look back ~24h worth of blocks (~7200 blocks at ~12s each), chunked at 2000
  const lookback = 7200;
  const fromBlock = Math.max(0, latest - lookback);

  const chunks: Array<[number, number]> = [];
  for (let start = fromBlock; start <= latest; start += 2000) {
    chunks.push([start, Math.min(start + 1999, latest)]);
  }

  const allLogs: Array<{
    transactionHash: string;
    topics: string[];
    data: string;
    blockNumber: string;
    address: string;
  }> = [];

  for (const [from, to] of chunks) {
    try {
      // USDC sent by wallet
      const sentLogs = await rpc('eth_getLogs', [{
        fromBlock: '0x' + from.toString(16),
        toBlock:   '0x' + to.toString(16),
        address: USDC_ADDRESS,
        topics: [TRANSFER_TOPIC, padAddr(walletLower)],
      }]);
      // USDC received by wallet
      const recvLogs = await rpc('eth_getLogs', [{
        fromBlock: '0x' + from.toString(16),
        toBlock:   '0x' + to.toString(16),
        address: USDC_ADDRESS,
        topics: [TRANSFER_TOPIC, null, padAddr(walletLower)],
      }]);
      // Check-in events from SettleXPoints contract
      const checkinLogs = await rpc('eth_getLogs', [{
        fromBlock: '0x' + from.toString(16),
        toBlock:   '0x' + to.toString(16),
        address: SETTLEX_POINTS,
        topics: [CHECKIN_TOPIC_KNOWN, padAddr(walletLower)],
      }]);

      allLogs.push(...(sentLogs ?? []), ...(recvLogs ?? []), ...(checkinLogs ?? []));
    } catch {
      // Silently skip chunks that fail
    }
  }

  if (allLogs.length === 0) return [];

  // Fetch timestamps for unique block numbers
  const blockNums = [...new Set(allLogs.map(l => l.blockNumber))];
  const blockTimes = new Map<string, number>();
  await Promise.all(
    blockNums.map(async (bn) => {
      try {
        const block = await rpc('eth_getBlockByNumber', [bn, false]);
        if (block?.timestamp) blockTimes.set(bn, parseInt(block.timestamp, 16));
      } catch { /* ignore */ }
    })
  );

  const txMap = new Map<string, Tx>();

  for (const log of allLogs) {
    const hash = log.transactionHash;
    if (txMap.has(hash)) continue; // deduplicate

    const ts = blockTimes.get(log.blockNumber) ?? 0;

    // Check-in event from SettleXPoints
    if (log.address.toLowerCase() === SETTLEX_POINTS.toLowerCase()) {
      txMap.set(hash, {
        hash,
        type: 'checkin',
        amount: '',
        counterpart: SETTLEX_POINTS,
        timestamp: ts,
        blockNumber: log.blockNumber,
      });
      continue;
    }

    // USDC Transfer
    if (log.topics.length >= 3) {
      const from = '0x' + log.topics[1].slice(-40);
      const to   = '0x' + log.topics[2].slice(-40);
      const rawAmount = log.data && log.data !== '0x' ? BigInt(log.data) : 0n;
      const amount = (Number(rawAmount) / 1e6).toFixed(2);

      if (from.toLowerCase() === walletLower) {
        txMap.set(hash, { hash, type: 'send',    amount, counterpart: to,   timestamp: ts, blockNumber: log.blockNumber });
      } else {
        txMap.set(hash, { hash, type: 'receive', amount, counterpart: from, timestamp: ts, blockNumber: log.blockNumber });
      }
    }
  }

  return [...txMap.values()].sort((a, b) => b.timestamp - a.timestamp);
}

const KIND_CONFIG: Record<Kind, { bg: string; text: string; icon: typeof Zap }> = {
  send:    { bg: 'bg-red-50',    text: 'text-red-600',    icon: ArrowUpRight  },
  receive: { bg: 'bg-green-50',  text: 'text-green-600',  icon: ArrowDownLeft },
  swap:    { bg: 'bg-[#EDEBFF]', text: 'text-[#6D5DF6]',  icon: Repeat2       },
  bridge:  { bg: 'bg-[#E0F2FE]', text: 'text-[#0284C7]',  icon: Link2         },
  points:  { bg: 'bg-[#EFF6FF]', text: 'text-[#3B82F6]',  icon: Zap           },
  approve: { bg: 'bg-[#F3F2FF]', text: 'text-[#5A6178]',  icon: ShieldCheck   },
  other:   { bg: 'bg-[#F3F2FF]', text: 'text-[#5A6178]',  icon: ReceiptText   },
};

function TxRow({ tx }: { tx: Row }) {
  const cfg = KIND_CONFIG[tx.kind] ?? KIND_CONFIG.other;
  const Icon = cfg.icon;
  const date = tx.timestamp
    ? new Date(tx.timestamp * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

  // Swaps have long amounts ("0.47 EURC → 0.50 USDC"). On a phone they would squeeze the title to nothing,
  // so long amounts sit under the title there and stay on the right once there is room.
  const longAmount = (tx.amountLabel?.length ?? 0) > 16;
  const amountColor = tx.amountDir === 'in' ? 'text-green-600' : 'text-[#1C1C1E]';

  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#F3F2FF] px-4 py-3.5 last:border-0">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${cfg.bg} ${cfg.text}`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#1C1C1E]">
            <span className="truncate">{tx.title}</span>
            {tx.failed && <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">Failed</span>}
          </p>
          <p className="truncate text-xs text-[#8A90A8]">
            {tx.detail}{tx.detail ? ' · ' : ''}{date}
          </p>
          {longAmount && tx.amountLabel && (
            <p className={`mt-0.5 text-[13px] font-bold tabular-nums sm:hidden ${amountColor}`}>{tx.amountLabel}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {tx.amountLabel && (
          <span className={`text-right text-sm font-bold tabular-nums ${amountColor} ${longAmount ? 'hidden sm:block' : ''}`}>
            {tx.amountLabel}
          </span>
        )}
        <a
          href={`${ARC_EXPLORER}/tx/${tx.hash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#D1D5DB] transition-colors hover:text-[#3B82F6]"
          aria-label="View on explorer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}

export default function TransactionsHistoryPage() {
  const { walletAddress, isConnected } = useWallet();

  const [transactions, setTransactions] = useState<Row[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [source, setSource] = useState<'zerion' | 'rpc'>('zerion');
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState('All');
  const [loadError, setLoadError] = useState<string | null>(null);
  const walletRef = useRef<string | null>(null);

  const filters = ['All', 'Sent', 'Received', 'Swaps', 'Bridge', 'Points', 'Approvals'];

  // Fetch one page from Zerion via our server route. Throws on any failure so the caller can fall back.
  const fetchZerion = useCallback(async (wallet: string, after?: string) => {
    const qs = new URLSearchParams({ address: wallet });
    if (after) qs.set('after', after);
    const res = await fetch(`/api/zerion/transactions?${qs.toString()}`);
    if (!res.ok) throw new Error(`zerion ${res.status}`);
    return (await res.json()) as { items: Row[]; next: string | null };
  }, []);

  const load = useCallback(async () => {
    if (!walletAddress) return;
    const wallet = walletAddress;
    walletRef.current = wallet;
    setIsLoading(true);
    setLoadError(null);
    try {
      try {
        const page = await fetchZerion(wallet);
        if (walletRef.current !== wallet) return; // wallet changed mid-request
        setTransactions(page.items);
        setNextCursor(page.next);
        setSource('zerion');
      } catch {
        // Fallback: read recent USDC + check-in events straight from the Arc RPC
        const txs = await fetchTransactions(wallet);
        if (walletRef.current !== wallet) return;
        setTransactions(txs.map(legacyToRow));
        setNextCursor(null);
        setSource('rpc');
      }
    } catch (err) {
      console.error('tx load error', err);
      if (walletRef.current === wallet) setLoadError('Could not load transactions. Check your connection.');
    } finally {
      if (walletRef.current === wallet) setIsLoading(false);
    }
  }, [walletAddress, fetchZerion]);

  const loadMore = useCallback(async () => {
    if (!walletAddress || !nextCursor || isLoadingMore) return;
    const wallet = walletAddress;
    setIsLoadingMore(true);
    try {
      const page = await fetchZerion(wallet, nextCursor);
      if (walletRef.current !== wallet) return;
      setTransactions(prev => {
        const seen = new Set(prev.map(t => t.hash));
        return [...prev, ...page.items.filter(t => !seen.has(t.hash))];
      });
      setNextCursor(page.next);
    } catch {
      setLoadError('Could not load more. Try again in a moment.');
    } finally {
      setIsLoadingMore(false);
    }
  }, [walletAddress, nextCursor, isLoadingMore, fetchZerion]);

  useEffect(() => {
    if (isConnected && walletAddress) load();
    else {
      walletRef.current = null;
      setTransactions([]);
      setNextCursor(null);
    }
  }, [isConnected, walletAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  const filterMap: Record<string, Kind> = {
    Sent: 'send', Received: 'receive', Swaps: 'swap', Bridge: 'bridge', Points: 'points', Approvals: 'approve',
  };
  const filtered = transactions.filter(tx => {
    if (filter === 'All' && tx.kind === 'approve') return false; // approvals have their own chip
    if (filter !== 'All' && tx.kind !== filterMap[filter]) return false;
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return tx.hash.toLowerCase().includes(q) || tx.detail.toLowerCase().includes(q) || tx.title.toLowerCase().includes(q);
  });

  return (
    <PageLayout brandSide="right">
      <div className="bg-[var(--md-sys-color-background)] p-4 pb-28">
        <div className="flex items-center justify-between py-6">
          <h1 className="text-3xl font-semibold text-[var(--md-sys-color-on-background)]">Activity</h1>
          {isConnected && (
            <button
              onClick={load}
              disabled={isLoading}
              className="flex items-center gap-1.5 rounded-full border border-[#E7E5F6] bg-white px-3 py-2 text-sm font-medium text-[#5A6178] shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>

        <div className="mb-4 flex w-fit gap-1 rounded-full border border-[#E7E5F6] bg-white p-1 text-[13px] font-medium">
          <span className="rounded-full bg-[#FFE3EE] px-3.5 py-1.5 text-[#B4236B]">My activity</span>
          <Link href="/stats" className="rounded-full px-3.5 py-1.5 text-[#5A6178] hover:text-[#111827]">SettleX stats</Link>
        </div>

        {!isConnected ? (
          <div className="flex flex-col items-center justify-center rounded-[28px] border border-[#E7E5F6] bg-white py-16 text-center shadow-sm">
            <ReceiptText className="h-10 w-10 text-[#E7E5F6] mb-3" />
            <p className="font-semibold text-[#1C1C1E]">Connect your wallet</p>
            <p className="text-sm text-[#5A6178] mt-1">Connect to see your on-chain activity.</p>
          </div>
        ) : (
          <>
            <MonthCard />
            <div className="mb-4 flex items-center gap-3 rounded-[20px] border border-[#E7E5F6] bg-white px-4 py-3 shadow-[0_6px_18px_rgba(79,70,229,0.04)]">
              <Search className="h-5 w-5 text-[#5A6178] shrink-0" />
              <input
                type="text"
                placeholder="Search by address or tx hash"
                className="w-full border-none bg-transparent text-[var(--md-sys-color-on-surface)] outline-none placeholder:text-[#5A6178] text-sm"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>

            <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
              {filters.map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${filter === f ? 'bg-[#3B82F6] text-white' : 'bg-[#F3F2FF] text-[#5A6178]'}`}
                >
                  {f}
                </button>
              ))}
            </div>

            {loadError && (
              <div className="mb-4 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600">
                {loadError}
              </div>
            )}

            <div className="overflow-hidden rounded-[28px] border border-[#E7E5F6] bg-white shadow-[0_8px_24px_rgba(79,70,229,0.06)]">
              {isLoading ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="h-6 w-6 animate-spin text-[#3B82F6]" />
                </div>
              ) : filtered.length > 0 ? (
                filtered.map(tx => <TxRow key={tx.hash} tx={tx} />)
              ) : (
                <div className="p-16 text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#EFF6FF] text-[#3B82F6] mx-auto">
                    <ReceiptText className="h-7 w-7" />
                  </div>
                  <p className="font-semibold text-[#1C1C1E]">No transactions yet</p>
                  <p className="text-sm text-[#5A6178] mt-1">Your sends, receives, swaps, bridges and points activity appear here.</p>
                </div>
              )}
            </div>

            {nextCursor && !isLoading && filter === 'All' && !searchTerm && (
              <div className="mt-4 text-center">
                <button
                  onClick={loadMore}
                  disabled={isLoadingMore}
                  className="inline-flex items-center gap-2 rounded-full border border-[#E7E5F6] bg-white px-5 py-2 text-sm font-semibold text-[#5A6178] shadow-sm disabled:opacity-50"
                >
                  {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Load more
                </button>
              </div>
            )}

            {!isLoading && transactions.length > 0 && (
              <p className="mt-3 text-center text-[11px] text-[#8A90A8]">
                {source === 'zerion'
                  ? 'Activity on Arc Mainnet, powered by Zerion.'
                  : 'Showing recent activity (last 24 hours) read directly from Arc.'}
              </p>
            )}

            {walletAddress && (
              <div className="mt-4 text-center">
                <a
                  href={`${ARC_EXPLORER}/address/${walletAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3B82F6]"
                >
                  <ExternalLink className="h-4 w-4" />
                  View full history on Arc Explorer
                </a>
              </div>
            )}
          </>
        )}
      </div>
    </PageLayout>
  );
}
