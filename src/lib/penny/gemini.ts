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
export interface GeminiTool { name: string; description: string; parameters: Record<string, unknown> }

export class PennyAiError extends Error {
  constructor(public code: 'not_configured' | 'busy' | 'failed', message: string) { super(message); }
}

// Models available on Google's free tier, best first. Override with GEMINI_MODEL / GEMINI_MODEL_FALLBACKS.
const DEFAULT_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACKS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite'];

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
  for (const model of modelChain()) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    try {
      const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      lastStatus = res.status;
      if (res.status === 429 || res.status === 503) { busy = true; continue; }   // quota or overload: try the next model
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
      return content;
    } catch (err) {
      if (err instanceof PennyAiError) throw err;
      busy = true; // timeout / network: treat as temporarily unavailable
    } finally {
      clearTimeout(timer);
    }
  }
  if (busy) throw new PennyAiError('busy', 'The AI service is busy right now');
  throw new PennyAiError('failed', `No AI model was available (last status ${lastStatus})`);
}
