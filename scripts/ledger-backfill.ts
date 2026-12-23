/**
 * One-time (and repeatable) seeding of the verified ledger from history that can be PROVEN on-chain.
 *
 *   bun run scripts/ledger-backfill.ts
 *
 * Sources: transactions touching the SettleX fee wallet (swaps and bridges that paid a fee, check-in fees)
 * and the SettleXPoints contracts (check-ins, task claims). Each hash is re-read from Arc by the same
 * verifier the live app uses, then stored with source = 'backfill'. Plain sends made before the ledger
 * existed can't be identified on-chain, so they are not included. Safe to re-run (existing rows are kept).
 */
import { verifyTransaction, feeWallet, POINTS_CONTRACTS } from '../src/lib/ledger/verify';
import { supabaseAdmin } from '../src/lib/supabase';

const key = process.env.ZERION_API_KEY;
if (!key) throw new Error('ZERION_API_KEY is required (used only to list transaction hashes)');
const auth = 'Basic ' + btoa(key + ':');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function listHashes(address: string): Promise<string[]> {
  const out: string[] = [];
  let url: string | null = `https://api.zerion.io/v1/wallets/${address}/transactions/?filter[chain_ids]=arc&filter[trash]=only_non_trash&page[size]=100`;
  for (let page = 0; page < 60 && url; page++) {
    let res = await fetch(url, { headers: { Authorization: auth, accept: 'application/json' } });
    for (let tries = 0; res.status === 429 && tries < 6; tries++) { await sleep(2000 * (tries + 1)); res = await fetch(url, { headers: { Authorization: auth, accept: 'application/json' } }); }
    if (!res.ok) { console.log(`  zerion ${res.status} for ${address.slice(0, 8)}…, stopping at page ${page}`); break; }
    const j: any = await res.json();
    for (const d of j.data ?? []) if (d.attributes?.hash && d.attributes.status === 'confirmed') out.push(String(d.attributes.hash).toLowerCase());
    url = j.links?.next ?? null;
    await sleep(1200);
  }
  return out;
}

const fee = feeWallet();
if (!fee) throw new Error('NEXT_PUBLIC_SWAP_FEE_RECIPIENT is not set');
const sources = [fee, ...POINTS_CONTRACTS];
const hashes = new Set<string>();
for (const a of sources) { const h = await listHashes(a); console.log(`found ${h.length} transactions for ${a.slice(0, 8)}…`); h.forEach((x) => hashes.add(x)); }
console.log(`checking ${hashes.size} unique transactions on-chain…`);

const skipped: Record<string, number> = {}; const added: Record<string, number> = {};
for (const hash of hashes) {
  const { data: existing } = await supabaseAdmin.from('activity_ledger').select('tx_hash').eq('tx_hash', hash).maybeSingle();
  if (existing) { skipped.already = (skipped.already ?? 0) + 1; continue; }
  const r = await verifyTransaction(hash, null);
  if (!r.ok) { skipped[r.reason] = (skipped[r.reason] ?? 0) + 1; continue; }
  const { error } = await supabaseAdmin.from('activity_ledger').upsert({ ...r.row, source: 'backfill' }, { onConflict: 'tx_hash', ignoreDuplicates: true });
  if (error) { console.log('  db error:', error.message); process.exit(1); }
  added[r.row.kind] = (added[r.row.kind] ?? 0) + 1;
}
console.log('added by kind:', added);
console.log('skipped:', skipped);
