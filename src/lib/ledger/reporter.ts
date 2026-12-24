/**
 * Reports SettleX transactions to the verified ledger.
 *
 * Every transaction SettleX asks the wallet to send goes through `provider.request('eth_sendTransaction')`
 * (viem, Circle App Kit and the points hook all use the same wallet provider). Wrapping that one method
 * lets us notice each transaction hash without touching each feature.
 *
 * Safety rules:
 *  - The wrapper never changes what the wallet returns or throws.
 *  - It makes NO extra requests to the wallet or its network connection. It only tells SettleX's own
 *    server, a few seconds later, and the server reads the chain itself (see verify.ts).
 *  - Every reporting step is fire-and-forget and swallows its own errors, so a failure here can
 *    never affect a payment.
 */
import { ACTIVITY_EVENT } from '@/lib/taskProgress';

type Provider = { request: (args: { method: string; params?: unknown }) => Promise<unknown> } & Record<string, unknown>;

const HASH = /^0x[a-fA-F0-9]{64}$/;
const APPROVE_SELECTOR = '0x095ea7b3';
const MARK = '__settlexReporter';

/** Wait this long before each attempt (Arc blocks are about half a second, so the first try usually works). */
const DEFAULT_DELAYS_MS = [4_000, 9_000, 20_000, 45_000];

let currentToken: string | null = null;
const reported = new Set<string>();

/** Keeps the latest sign-in session token available to the wrapper. */
export function setReporterToken(token: string | null) {
  currentToken = token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 'done' = nothing more to do (recorded, or the server said it isn't ours to record). 'retry' = try again later. */
async function postReport(hash: string): Promise<'done' | 'retry'> {
  if (!currentToken) return 'done';
  try {
    const res = await fetch('/api/ledger/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentToken}` },
      body: JSON.stringify({ txHash: hash }),
      cache: 'no-store',
    });
    if (res.status === 202) return 'retry';
    // Tell the rest of the app what the server verified (e.g. a swap), so tasks can complete by themselves.
    try {
      const j = (await res.json()) as { recorded?: boolean; kind?: string };
      if (j?.recorded && j.kind && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(ACTIVITY_EVENT, { detail: { kind: j.kind, hash } }));
      }
    } catch { /* the response body is optional */ }
    return 'done';
  } catch {
    return 'retry';
  }
}

export async function trackTransaction(hash: string, opts: { delaysMs?: number[] } = {}): Promise<void> {
  const h = hash.toLowerCase();
  if (reported.has(h)) return;
  reported.add(h);
  for (const delay of opts.delaysMs ?? DEFAULT_DELAYS_MS) {
    await sleep(delay);
    if ((await postReport(hash)) === 'done') return;
  }
}

/** Wraps `provider.request` once. Returns false if the provider can't be wrapped (then nothing changes). */
export function installActivityReporter(provider: unknown, opts: Parameters<typeof trackTransaction>[1] = {}): boolean {
  const p = provider as Provider | null;
  if (!p || typeof p.request !== 'function') return false;
  if ((p as Record<string, unknown>)[MARK]) return true;
  try {
    const original = p.request.bind(p) as Provider['request'];
    p.request = async (args) => {
      const result = await original(args);
      try {
        if (args?.method === 'eth_sendTransaction' && typeof result === 'string' && HASH.test(result)) {
          const tx = (Array.isArray(args.params) ? args.params[0] : null) as { data?: string } | null;
          const data = typeof tx?.data === 'string' ? tx.data.toLowerCase() : '';
          if (!data.startsWith(APPROVE_SELECTOR)) void trackTransaction(result, opts).catch(() => {});
        }
      } catch { /* never let reporting affect the wallet call */ }
      return result;
    };
    Object.defineProperty(p, MARK, { value: true, enumerable: false });
    return true;
  } catch {
    return false;
  }
}
