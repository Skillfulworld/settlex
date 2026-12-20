/**
 * POST /api/penny/info
 *
 * Penny for landing-page visitors. No wallet, no tools, no personal data: she answers from a
 * fixed fact sheet about SettleX and points people to launch the app for full services.
 * Visitors are limited per network address and in total so the free AI quota stays available
 * for signed-in users.
 */
import { NextRequest, NextResponse } from 'next/server';
import { generate, PennyAiError, type GeminiContent } from '@/lib/penny/gemini';
import { buildVisitorPrompt } from '@/lib/penny/knowledge';
import { hitVisitorLimit } from '@/lib/penny/limits';

export const dynamic = 'force-dynamic';

const MAX_MESSAGES = 8;
const MAX_TEXT = 400;

interface InMsg { role: 'user' | 'penny'; text: string }

function parseMessages(raw: unknown): InMsg[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: InMsg[] = [];
  for (const m of raw.slice(-MAX_MESSAGES)) {
    const o = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
    const role = o.role === 'user' || o.role === 'penny' ? o.role : null;
    const text = typeof o.text === 'string' ? o.text.trim().slice(0, MAX_TEXT) : '';
    if (!role || !text) continue;
    out.push({ role, text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  if (!out.length || out[out.length - 1].role !== 'user') return null;
  return out;
}

function toContents(messages: InMsg[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const m of messages) {
    const role = m.role === 'user' ? 'user' : 'model';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: m.text });
    else contents.push({ role, parts: [{ text: m.text }] });
  }
  return contents;
}

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || req.headers.get('x-real-ip') || 'unknown';
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad_request' }, { status: 400 }); }
  const messages = parseMessages(body.messages);
  if (!messages) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: 'not_configured' }, { status: 503 });

  const limit = await hitVisitorLimit(clientIp(req));
  if (!limit.allowed) {
    return NextResponse.json({ error: limit.reason === 'global' ? 'busy' : 'limit' }, { status: limit.reason === 'global' ? 503 : 429 });
  }

  try {
    const content = await generate({ system: buildVisitorPrompt(), contents: toContents(messages), tools: [] });
    const reply = content.parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('').trim()
      || 'Sorry, I got a bit tangled up there. Could you ask that again?';
    return NextResponse.json({ reply });
  } catch (err) {
    if (err instanceof PennyAiError) {
      if (err.code === 'busy') return NextResponse.json({ error: 'busy' }, { status: 503 });
      if (err.code === 'not_configured') return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }
    console.error('[penny/info] failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'failed' }, { status: 502 });
  }
}
