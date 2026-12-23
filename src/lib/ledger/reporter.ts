/**
 * Reports SettleX transactions to the verified ledger.
 *
 * Every transaction SettleX asks the wallet to send goes through `provider.request('eth_sendTransaction')`
 * (viem, Circle App Kit and the points hook all use the same wallet provider). Wrapping that one method
 * lets us report each hash once it is mined, without touching each feature. The wrapper never changes
 * what the wallet returns or throws, and every reporting step is fire-and-forget and error-swallowing:
 * a failure here can never affect a payment.
 *
 * The server does not trust the report. It re-reads the transaction from Arc (see verify.ts).
 */

type Provider = { request: (args: { method: string; params?: unknown }) => Promise<unknown> } & Record<string, unknown>;

const HASH = /^0x[a-fA-F0-9]{64}$/;
const APPROVE_SELECTOR = '0x095ea7b3';
const MARK = '__settlexReporter';

let currentToken: string | null = null;
const reported = new Set<string>();

/** Keeps the latest sign-in session token available to the wrapper. */
export function setReporterToken(token: string | null) {
  currentToken = token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForReceipt(request: Provider['request'], hash: string, timeoutMs: number, pollMs: number): Promise<'success' | 'failed' | 'timeout'> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = (await request({ method: 'eth_getTransactionReceipt', params: [hash] })) as { status?: string } | null;
      if (r) return r.status === '0x1' || r.status === '0x01' ? 'success' : 'failed';
    } catch { /* keep polling */ }
    await sleep(pollMs);
  }
  return 'timeout';
}

async function postReport(hash: string): Promise<'done' | 'retry'> {
  if (!currentToken) return 'done';
  try {
    const res = await fetch('/api/ledger/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentToken}` },
      body: JSON.stringify({ txHash: hash }),
      cache: 'no-store',
    });
    return res.status === 202 ? 'retry' : 'done';
  } catch {
    return 'retry';
  }
}

export async function trackTransaction(request: Provider['request'], hash: string, opts: { timeoutMs?: number; pollMs?: number; retryMs?: number } = {}): Promise<void> {
  const h = hash.toLowerCase();
  if (reported.has(h)) return;
  reported.add(h);
  const status = await waitForReceipt(request, hash, opts.timeoutMs ?? 90_000, opts.pollMs ?? 2_000);
  if (status !== 'success') return;
  for (let attempt = 0; attempt < 4; attempt++) {
    if ((await postReport(hash)) === 'done') return;
    await sleep(opts.retryMs ?? 3_000);
  }
}

/** Wraps `provider.request` once. Returns false if the provider can't be wrapped (then nothing changes). */
export function installActivityReporter(provider: unknown, opts: Parameters<typeof trackTransaction>[2] = {}): boolean {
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
          if (!data.startsWith(APPROVE_SELECTOR)) void trackTransaction(original, result, opts).catch(() => {});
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
