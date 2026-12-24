"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, Download, ExternalLink, ShieldCheck, Tag, Wallet, FileCheck2 } from 'lucide-react';
import type { PublicStats, LedgerKind } from '@/lib/ledger/stats';

const KIND_LABEL: Record<LedgerKind, string> = {
  send: 'Sends', swap: 'Swaps', bridge: 'Bridges', checkin: 'Daily check-ins', task: 'Task claims',
};
const display = { fontFamily: 'var(--font-display, inherit)' } as const;

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 });
const int = (n: number) => n.toLocaleString('en-US');
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The headline scoreboard: its own look (dark, with a live pulse and the 30-day rhythm), not a row of plain tiles. */
function Scoreboard({ stats }: { stats: PublicStats }) {
  const max = Math.max(1, ...stats.daily.map((d) => d.transactions));
  return (
    <section
      aria-label="SettleX totals"
      className="relative mt-6 overflow-hidden rounded-[32px] bg-gradient-to-br from-[#16334F] via-[#2A3A8F] to-[#5B4FE0] p-5 text-white shadow-[0_18px_44px_rgba(79,70,229,0.28)] sm:p-6"
    >
      <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-[#F472B6] opacity-30" />
      <div className="pointer-events-none absolute right-16 top-24 h-6 w-6 rotate-45 rounded-md bg-[#FFD66B] opacity-60" />
      <div className="pointer-events-none absolute -bottom-12 left-1/3 h-32 w-32 rounded-full bg-[#7EE2C0] opacity-20" />

      <div className="relative flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-[#7EE2C0] opacity-70 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#7EE2C0]" />
        </span>
        Live on Arc Mainnet
      </div>

      <p className="relative mt-5 text-[13px] text-white/70">Total volume</p>
      <p className="relative font-bold leading-none tabular-nums" style={{ ...display, fontSize: 'clamp(40px, 11vw, 60px)' }}>
        {usd(stats.totals.volumeUsd)}
      </p>

      <dl className="relative mt-5 grid grid-cols-3 divide-x divide-white/15 rounded-2xl bg-white/10 backdrop-blur-sm">
        {[
          ['Transactions', int(stats.totals.transactions)],
          ['Wallets', int(stats.totals.uniqueWallets)],
          ['Check-ins', int(stats.byKind.checkin.transactions)],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-3 sm:px-4">
            <dt className="text-[11px] text-white/70">{label}</dt>
            <dd className="mt-0.5 text-[22px] font-bold leading-none tabular-nums" style={display}>{value}</dd>
          </div>
        ))}
      </dl>

      <div className="relative mt-5">
        <div className="flex h-14 items-end gap-[3px]" role="img" aria-label="Transactions per day over the last 30 days">
          {stats.daily.map((d) => (
            <div
              key={d.date}
              title={`${d.date}: ${d.transactions} tx, ${usd(d.volumeUsd)}`}
              className="flex-1 rounded-t bg-white"
              style={{ height: `${d.transactions ? Math.max(8, (d.transactions / max) * 100) : 3}%`, opacity: d.transactions ? 0.85 : 0.2 }}
            />
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-white/60">
          <span>{stats.daily[0]?.date}</span>
          <span>Last 30 days</span>
          <span>{stats.daily.at(-1)?.date}</span>
        </div>
      </div>
    </section>
  );
}

function Step({ icon: Icon, title, children }: { icon: typeof Wallet; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-[#E7E5F6] bg-white p-4">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]"><Icon size={18} /></span>
      <div className="min-w-0 text-[13px] leading-relaxed text-[#5A6178]">
        <p className="text-[14px] font-semibold text-[#111827]">{title}</p>
        {children}
      </div>
    </div>
  );
}

export default function StatsPage() {
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [includeTeam, setIncludeTeam] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    fetch(`/api/stats${includeTeam ? '?all=1' : ''}`, { cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()) as PublicStats; })
      .then((s) => { if (!cancelled) { setStats(s); setState('ready'); } })
      .catch(() => { if (!cancelled) setState('unavailable'); });
    return () => { cancelled = true; };
  }, [includeTeam]);

  const explorer = stats?.verify.explorer ?? 'https://explorer.arc.io';
  const kindTotal = stats ? Math.max(1, stats.totals.transactions) : 1;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-6 min-[900px]:pb-10">
      <div className="mb-4 flex w-fit gap-1 rounded-full border border-[#E7E5F6] bg-white p-1 text-[13px] font-medium">
        <Link href="/transactions" className="rounded-full px-3.5 py-1.5 text-[#5A6178] hover:text-[#111827]">My activity</Link>
        <span className="rounded-full bg-[#FFE3EE] px-3.5 py-1.5 text-[#B4236B]">SettleX stats</span>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFE3EE] px-3 py-1 text-[12px] font-semibold text-[#B4236B]">
        <BadgeCheck size={14} /> Verified on Arc Mainnet
      </span>
      <h1 className="mt-3 text-[30px] font-bold leading-tight text-[#111827]" style={display}>SettleX on Arc</h1>
      <p className="mt-1.5 max-w-xl text-[14px] leading-relaxed text-[#5A6178]">
        Live numbers for payments, swaps, bridges and check-ins made through SettleX. Each transaction is re-read from the chain by our server before it is counted, and you can check every one yourself below.
      </p>

      {state === 'unavailable' && (
        <p className="mt-6 rounded-2xl border border-[#E7E5F6] bg-white p-4 text-[14px] text-[#5A6178]">The stats are not available right now. Please try again in a moment.</p>
      )}

      {state === 'loading' && (
        <div className="mt-6 h-[300px] animate-pulse rounded-[32px] bg-[#ECEAFB]" aria-hidden />
      )}

      {state === 'ready' && stats && (
        <>
          <Scoreboard stats={stats} />

          {stats.totals.transactions === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-[#D9D5F5] bg-white p-5 text-[14px] text-[#5A6178]">
              No verified transactions yet. New activity appears here within a minute of being confirmed on Arc.
            </p>
          ) : (
            <>
              <section className="mt-4 rounded-2xl border border-[#E7E5F6] bg-white p-4">
                <h2 className="text-[15px] font-semibold text-[#111827]" style={display}>By activity</h2>
                <ul className="mt-3 space-y-3">
                  {(Object.keys(KIND_LABEL) as LedgerKind[]).map((k) => {
                    const row = stats.byKind[k];
                    return (
                      <li key={k}>
                        <div className="flex items-baseline justify-between text-[13px]">
                          <span className="font-medium text-[#111827]">{KIND_LABEL[k]}</span>
                          <span className="tabular-nums text-[#5A6178]">{int(row.transactions)} tx{row.volumeUsd > 0 ? ` · ${usd(row.volumeUsd)}` : ''}</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#F1F0FF]">
                          <div className="h-full rounded-full bg-[#6D5DF6]" style={{ width: `${Math.max(row.transactions ? 3 : 0, (row.transactions / kindTotal) * 100)}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

            </>
          )}

          <p className="mt-3 text-[12px] text-[#8A90A8]">
            {(stats.scope.excludedWallets > 0 || includeTeam) && (
              <>
                {stats.scope.includesTeamWallets ? 'Includes SettleX team and test wallets.' : 'Excludes SettleX team and test wallets.'}{' '}
                <button type="button" onClick={() => setIncludeTeam((v) => !v)} className="font-medium text-[#6D5DF6] underline-offset-2 hover:underline">
                  {stats.scope.includesTeamWallets ? 'Hide them' : 'Include them'}
                </button>
                {' · '}
              </>
            )}
            Updated {new Date(stats.generatedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
          </p>

          <h2 className="mt-8 text-[20px] font-bold text-[#111827]" style={display}>Verify it yourself</h2>
          <p className="mt-1 text-[14px] text-[#5A6178]">You don&apos;t have to trust this page. Independent ways to check the numbers on the Arc explorer:</p>

          <div className="mt-4 space-y-3">
            <Step icon={Wallet} title="The SettleX fee wallet">
              Every swap and bridge pays SettleX&apos;s small fee to one public wallet, and every check-in pays 0.01 USDC. Add up its incoming transfers.
              {stats.verify.feeWallet && (
                <a className="mt-1.5 flex items-center gap-1 break-all font-mono text-[12px] text-[#6D5DF6] hover:underline" href={`${explorer}/address/${stats.verify.feeWallet}`} target="_blank" rel="noopener noreferrer">
                  {shortAddr(stats.verify.feeWallet)} <ExternalLink size={12} />
                </a>
              )}
            </Step>
            <Step icon={FileCheck2} title="The points contract">
              Every daily check-in and task claim is an on-chain event from the SettleXPoints contract.
              <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {stats.verify.pointsContracts.map((a, i) => (
                  <a key={a} className="flex items-center gap-1 font-mono text-[12px] text-[#6D5DF6] hover:underline" href={`${explorer}/address/${a}`} target="_blank" rel="noopener noreferrer">
                    {i === stats.verify.pointsContracts.length - 1 ? 'Current' : 'First version'} · {shortAddr(a)} <ExternalLink size={12} />
                  </a>
                ))}
              </span>
            </Step>
            {stats.taggedShare > 0 && (
            <Step icon={Tag} title="The SettleX tag on transactions">
              Check-ins, task claims and Uniswap swaps built by SettleX end with a short tag for <span className="font-semibold text-[#111827]">&quot;{stats.verify.attributionCode}&quot;</span> (ERC-8021 transaction attribution). Open any such transaction on the explorer, view its raw input data, and it ends with <span className="font-mono text-[11px] break-all">…0b02 8021 8021 8021 8021 8021 8021 8021 8021</span>.
              {stats.totals.transactions > 0 && <span className="mt-1 block text-[12px]">{Math.round(stats.taggedShare * 100)}% of the transactions above carry the tag. Sends, bridges and Peach swaps are built by other software and can&apos;t be tagged.</span>}
            </Step>
            )}
            <Step icon={ShieldCheck} title="Every transaction, one by one">
              Download the full list of verified transaction hashes with amounts and explorer links, and spot-check any of them. Wallet addresses are left out.
              <a className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#6D5DF6] px-4 text-[13px] font-semibold text-white hover:bg-[#5B4DE0]" href={`/api/stats/export${includeTeam ? '?all=1' : ''}`}>
                <Download size={14} /> Download CSV
              </a>
            </Step>
          </div>

          <h2 className="mt-8 text-[16px] font-semibold text-[#111827]" style={display}>How we count</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-[#5A6178]">
            <li>Only transactions that succeeded on Arc Mainnet and were sent by the wallet that reported them.</li>
            <li>Volume is the USDC side of each action: the amount sent, the USDC leg of a swap, or the amount bridged (counted once, never twice).</li>
            <li>Swaps between two non-USDC tokens count as a transaction but not toward volume.</li>
            <li>Bridges are counted from Arc to other chains. Check-ins and task claims are counted as transactions, not volume.</li>
            <li>History from before verification began is added only where it can be proven on-chain.</li>
          </ul>

          <p className="mt-6 text-[12px] leading-relaxed text-[#8A90A8]">
            SettleX is an independent app built on Arc and Circle infrastructure. Numbers are informational and are not financial advice. Questions? <Link href="/settings" className="text-[#6D5DF6] hover:underline">Contact us</Link>.
          </p>
        </>
      )}
    </div>
  );
}
