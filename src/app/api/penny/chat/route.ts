/**
 * POST /api/penny/chat
 *
 * Penny, the SettleX assistant. Requires a signed-in wallet session. The model only ever
 * returns text or asks to run a READ-ONLY tool; it cannot move money, and it never sees
 * wallet addresses (only contact names, balances and activity summaries).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSessionWallet } from '@/lib/session';
import { generate, PennyAiError, type GeminiContent } from '@/lib/penny/gemini';
import { buildSystemPrompt, sanitizeContext } from '@/lib/penny/prompt';
import { availableTools, runTool, PREPARE_SEND } from '@/lib/penny/tools';
import { validateSendArgs, ADDRESS_PATTERN, type SendAction } from '@/lib/penny/sendAction';
import { PREPARE_SWAP, PREPARE_BRIDGE, PREPARE_CHECKIN, GET_CONTACT_DETAILS, validateSwapArgs, validateBridgeArgs, validateContactLookupArgs, type SwapAction, type BridgeAction, type CheckInAction, type ContactLookupAction } from '@/lib/penny/tradeActions';
import { hitDailyLimit } from '@/lib/penny/limits';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_MESSAGES = 12;
const MAX_TEXT = 800;
const MAX_TOOL_ROUNDS = 3;

interface InMsg { role: 'user' | 'penny'; text: string }

function parseMessages(raw: unknown): InMsg[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: InMsg[] = [];
  for (const m of raw.slice(-MAX_MESSAGES)) {
    const o = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
    const role = o.role === 'user' || o.role === 'penny' ? o.role : null;
    // Defence in depth: the browser already swaps typed addresses for ADDRESS_n; strip any that remain
    const text = typeof o.text === 'string' ? o.text.trim().slice(0, MAX_TEXT).replace(ADDRESS_PATTERN, '[address hidden]') : '';
    if (!role || !text) continue;
    out.push({ role, text });
  }
  // must start with and end on a user message
  while (out.length && out[0].role !== 'user') out.shift();
  if (!out.length || out[out.length - 1].role !== 'user') return null;
  return out;
}

function toContents(messages: InMsg[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const m of messages) {
    const role = m.role === 'user' ? 'user' : 'model';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: m.text });   // keep roles alternating
    else contents.push({ role, parts: [{ text: m.text }] });
  }
  return contents;
}

/** Tools whose result is a card the browser shows (nothing is done on the server). */
const CARD_TOOLS = [PREPARE_SEND, PREPARE_SWAP, PREPARE_BRIDGE, PREPARE_CHECKIN, GET_CONTACT_DETAILS];

export async function POST(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad_request' }, { status: 400 }); }
  const messages = parseMessages(body.messages);
  if (!messages) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const ctx = sanitizeContext(body.context);

  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: 'not_configured' }, { status: 503 });

  const usage = await hitDailyLimit(wallet);
  if (!usage.allowed) return NextResponse.json({ error: 'limit', limit: usage.limit }, { status: 429 });

  const system = buildSystemPrompt(ctx);
  const tools = availableTools();
  const contents = toContents(messages);
  const origin = new URL(req.url).origin;

  try {
    let reply = '';
    let action: SendAction | SwapAction | BridgeAction | CheckInAction | ContactLookupAction | undefined;
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const content = await generate({ system, contents, tools: round < MAX_TOOL_ROUNDS ? tools : [] });
      const calls = content.parts.filter((p) => p.functionCall);
      if (calls.length === 0) {
        reply = content.parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('').trim();
        break;
      }
      // A payment, swap or bridge request: validate it and hand it to the browser as a card. Nothing is done here.
      const tradeCall = calls.find((p) => CARD_TOOLS.includes(p.functionCall!.name));
      let tradeError: { reason: string } | null = null;
      if (tradeCall) {
        const args = (tradeCall.functionCall!.args ?? {}) as Record<string, unknown>;
        const said = content.parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('').trim();
        const name = tradeCall.functionCall!.name;
        if (name === PREPARE_SEND) {
          const checked = validateSendArgs(args);
          if (checked.ok) { action = checked.action; reply = said || `Got it! Here is the payment of ${checked.action.amount} USDC. Please review it below.`; break; }
          tradeError = { reason: checked.reason };
        } else if (name === PREPARE_SWAP) {
          const checked = validateSwapArgs(args);
          if (checked.ok) { action = checked.action; reply = said || 'Let me get you a live quote.'; break; }
          tradeError = { reason: checked.reason };
        } else if (name === PREPARE_CHECKIN) {
          action = { type: 'prepare_checkin' }; reply = said || 'Let us get your daily check-in ready. Please review it below.'; break;
        } else if (name === GET_CONTACT_DETAILS) {
          const checked = validateContactLookupArgs(args);
          if (checked.ok) { action = checked.action; reply = said || 'Here are the details.'; break; }
          tradeError = { reason: checked.reason };
        } else {
          const checked = validateBridgeArgs(args);
          if (checked.ok) { action = checked.action; reply = said || 'Got it! Here is the bridge. Please review it below.'; break; }
          tradeError = { reason: checked.reason };
        }
        // let the model ask the user a question instead
      }

      // Run the (read-only) tools, then give the results back to the model.
      contents.push(content);                       // the model's turn, passed back unchanged
      const responses = await Promise.all(
        calls.map(async (p) => ({
          functionResponse: {
            name: p.functionCall!.name,
            response:
              CARD_TOOLS.includes(p.functionCall!.name)
                ? { error: tradeError?.reason ?? 'invalid_arguments', note: 'Nothing was prepared. Ask the user for the missing or valid detail. Sends only support USDC; swaps support USDC, EURC and cirBTC; bridges only USDC between Arc, Ethereum, Base, Arbitrum, Optimism, Polygon and Avalanche.' }
                : await runTool(p.functionCall!.name, (p.functionCall!.args ?? {}) as Record<string, unknown>, { wallet, origin }),
          },
        })),
      );
      contents.push({ role: 'user', parts: responses });
    }
    if (!reply) reply = 'Sorry, I got a bit tangled up there. Could you ask that again?';
    return NextResponse.json({ reply, ...(action ? { action } : {}), remaining: Math.max(0, usage.limit - usage.used) });
  } catch (err) {
    if (err instanceof PennyAiError) {
      const status = err.code === 'busy' ? 503 : err.code === 'not_configured' ? 503 : 502;
      return NextResponse.json({ error: err.code }, { status });
    }
    console.error('[penny] chat failed', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
