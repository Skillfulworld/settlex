/**
 * Thin adapter around Google's Gemini `generateContent` REST API (free tier friendly).
 * Kept provider-shaped on purpose: swapping vendors later only touches this file.
 */

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  [key: string]: unknown; // thought signatures etc. must be passed back unchanged
}
export interface GeminiContent { role: 'user' | 'model'; parts: GeminiPart[] }
export interface GeminiTool { name: string; description: string; parameters?: Record<string, unknown> }

export class PennyAiError extends Error {
  constructor(public code: 'not_configured' | 'busy' | 'failed', message: string) { super(message); }
}

// Free-tier models, fastest first. Penny's replies are short and tool-driven, so speed matters more than size:
// the light model answers in about a second, the bigger ones take much longer. Override with GEMINI_MODEL / GEMINI_MODEL_FALLBACKS.
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FALLBACKS = ['gemini-4-hydrogen', 'gemini-3.6-flash'];

// Models that said "out of quota" are skipped until Google says they are back, so a user is never
// made to wait on a model that will refuse anyway. (Per server instance; resets on a cold start.)
const cooldownUntil = new Map<string, number>();
const MAX_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const ATTEMPT_TIMEOUT_MS = 8_000;       // one model
const TOTAL_BUDGET_MS = 18_000;         // all models together

function cooldownFromBody(text: string): number {
  // "retryDelay": "66163s" for daily limits, a few seconds for per-minute limits
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(text);
  const secs = m ? Number(m[1]) : /PerDay/i.test(text) ? 3600 : 30;
  return Math.min(Math.max(secs, 5) * 1000, MAX_COOLDOWN_MS);
}

function modelChain(): string[] {
  const primary = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const extra = (process.env.GEMINI_MODEL_FALLBACKS ?? DEFAULT_FALLBACKS.join(','))
    .split(',').map((m) => m.trim()).filter(Boolean);
  return Array.from(new Set([primary, ...extra]));
}

export async function generate(opts: {
  system: string;
  contents: GeminiContent[];
  tools?: GeminiTool[];
}): Promise<GeminiContent> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new PennyAiError('not_configured', 'GEMINI_API_KEY is not set');
  const base = (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: opts.contents,
    ...(opts.tools?.length
      ? { tools: [{ functionDeclarations: opts.tools }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } } }
      : {}),
    generationConfig: { temperature: 0.5, maxOutputTokens: 1200 },
  };

  let busy = false;
  let lastStatus = 0;
  const started = Date.now();
  const now = () => Date.now();
  // Skip models that are known to be out of quota; if every model is cooling down, try them all anyway
  const chain = modelChain();
  const usable = chain.filter((m) => (cooldownUntil.get(m) ?? 0) <= now());
  for (const model of usable.length ? usable : chain) {
    if (now() - started > TOTAL_BUDGET_MS) { busy = true; break; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      lastStatus = res.status;
      if (res.status === 429 || res.status === 503) {                           // quota or overload: try the next model
        busy = true;
        if (res.status === 429) cooldownUntil.set(model, now() + cooldownFromBody(await res.text().catch(() => '')));
        continue;
      }
      if (res.status === 404) continue;                                          // model retired: try the next one
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.error('[penny] gemini error', model, res.status, text.slice(0, 300));
        throw new PennyAiError('failed', `AI request failed (${res.status})`);
      }
      const json = await res.json();
      const content = json?.candidates?.[0]?.content as GeminiContent | undefined;
      if (!content || !Array.isArray(content.parts)) {
        // blocked or empty answer
        return { role: 'model', parts: [{ text: 'Hmm, I could not put an answer together for that. Could you ask it another way?' }] };
      }
      cooldownUntil.delete(model);
      return content;
    } catch (err) {
      if (err instanceof PennyAiError) throw err;
      busy = true; // timeout / network: treat as temporarily unavailable
      cooldownUntil.set(model, now() + 60_000);   // a model that hangs is skipped for a minute
    } finally {
      clearTimeout(timer);
    }
  }
  if (busy) throw new PennyAiError('busy', 'The AI service is busy right now');
  throw new PennyAiError('failed', `No AI model was available (last status ${lastStatus})`);
}
