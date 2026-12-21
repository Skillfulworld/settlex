import { supabaseAdmin } from '@/lib/supabase';
import type { GeminiTool } from './gemini';
import { PENNY_FEATURES } from './features';
import { cleanName } from './prompt';
import { PREPARE_SWAP, PREPARE_BRIDGE, PREPARE_CHECKIN, GET_CONTACT_DETAILS } from './tradeActions';

export const PREPARE_SEND = 'prepare_send';

/** Tools the model may call. Read-only: nothing here can move money. */
export function availableTools(): GeminiTool[] {
  const tools: GeminiTool[] = [];
  if (PENNY_FEATURES.history) {
    tools.push({
      name: 'get_activity',
      description:
        'Get the user\'s recent transactions on Arc Mainnet (sends, receives, swaps, bridges, check-ins). ' +
        'Use it to answer questions about what the user did or received.',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['all', 'send', 'receive', 'swap', 'bridge', 'points'],
            description: 'Only return this kind of transaction. Default all.',
          },
          days: { type: 'integer', description: 'Only look back this many days (1 to 90). Default 30.' },
          limit: { type: 'integer', description: 'How many to return (1 to 15). Default 10.' },
        },
      },
    });
  }
  if (PENNY_FEATURES.send) {
    tools.push({
      name: PREPARE_SEND,
      description:
        'Prepare a USDC payment to a saved contact for the user to review and confirm. This does NOT send money: ' +
        'the app shows the user a card and they confirm it in their wallet. Only call it when you know both who and how much; otherwise ask the user.',
      parameters: {
        type: 'object',
        properties: {
          recipient: {
            type: 'string',
            description:
              'The saved contact name exactly as the user said it (for example "Alice"). If the user gave a wallet address, pass its placeholder such as ADDRESS_1. Never write an address yourself.',
          },
          amount: { type: 'string', description: 'The amount as a plain decimal string, for example "10" or "2.5".' },
          token: { type: 'string', enum: ['USDC'], description: 'Only USDC is supported for sends right now.' },
        },
        required: ['recipient', 'amount'],
      },
    });
  }
  if (PENNY_FEATURES.swap) {
    tools.push({
      name: PREPARE_SWAP,
      description:
        'Prepare a token swap on Arc Mainnet for the user to review and confirm. This does NOT swap anything: the app fetches a live quote and shows a card, ' +
        'and the user confirms in their wallet. Only call it when you know the two tokens and either an amount or a share of their balance; otherwise ask.',
      parameters: {
        type: 'object',
        properties: {
          from_token: { type: 'string', enum: ['USDC', 'EURC', 'cirBTC'], description: 'The token the user wants to sell.' },
          to_token: { type: 'string', enum: ['USDC', 'EURC', 'cirBTC'], description: 'The token the user wants to receive.' },
          amount: { type: 'string', description: 'How much of from_token to sell, as a plain decimal string such as "10" or "0.5". Leave out if you use percent.' },
          percent: { type: 'string', enum: ['25', '50', '75', '100'], description: 'Instead of amount: this share of the user\'s from_token balance (for "half", use 50).' },
        },
        required: ['from_token', 'to_token'],
      },
    });
  }
  if (PENNY_FEATURES.bridge) {
    tools.push({
      name: PREPARE_BRIDGE,
      description:
        'Prepare a USDC bridge between two chains for the user to review and confirm. This does NOT move anything: the app shows a card and the user confirms each step in their wallet. ' +
        'Only USDC can be bridged. Only call it when you know the destination chain and the amount; otherwise ask.',
      parameters: {
        type: 'object',
        properties: {
          to_chain: { type: 'string', enum: ['Arc', 'Ethereum', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche'], description: 'The chain to send USDC to.' },
          from_chain: { type: 'string', enum: ['Arc', 'Ethereum', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche'], description: 'The chain to send USDC from. Default Arc if the user does not say.' },
          amount: { type: 'string', description: 'How much USDC to bridge, as a plain decimal string such as "25".' },
        },
        required: ['to_chain', 'amount'],
      },
    });
  }
  if (PENNY_FEATURES.checkin) {
    tools.push({
      name: PREPARE_CHECKIN,
      description:
        'Prepare the user\'s daily points check-in. This does NOT check in: the app shows a card with the reward and a 0.01 USDC fee, and the user confirms in their wallet. ' +
        'Call it when the user asks to check in or claim their daily points. It takes no inputs.',
    });
  }
  if (PENNY_FEATURES.contacts) {
    tools.push({
      name: GET_CONTACT_DETAILS,
      description:
        'Show the wallet address(es) saved for one of the user\'s contacts. The app displays them on a card; you never see or write the address. ' +
        'Call it when the user asks for a contact\'s wallet address or which wallets a contact has.',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string', description: 'The contact\'s name exactly as the user said it.' } },
        required: ['name'],
      },
    });
  }
  return tools;
}

const shortAddr = (a: string) => (a.length > 10 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** Map shortened addresses in activity text back to the user's saved contact names. */
async function contactNameMap(wallet: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const { data } = await supabaseAdmin
    .from('user_contacts')
    .select('name, wallets, deleted_at')
    .eq('owner_wallet', wallet.toLowerCase())
    .is('deleted_at', null)
    .limit(1000);
  for (const c of data ?? []) {
    const name = cleanName(c.name);
    if (!name || !Array.isArray(c.wallets)) continue;
    for (const w of c.wallets as { address?: string }[]) {
      if (typeof w?.address === 'string') map.set(shortAddr(w.address.toLowerCase()), name);
    }
  }
  return map;
}

export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: { wallet: string; origin: string },
): Promise<Record<string, unknown>> {
  if (name !== 'get_activity' || !PENNY_FEATURES.history) return { error: 'unknown_tool' };

  const kind = ['all', 'send', 'receive', 'swap', 'bridge', 'points'].includes(String(args.kind)) ? String(args.kind) : 'all';
  const days = Math.min(90, Math.max(1, Math.floor(Number(args.days)) || 30));
  const limit = Math.min(15, Math.max(1, Math.floor(Number(args.limit)) || 10));

  let items: { kind: string; title: string; detail: string; amountLabel: string; timestamp: number; failed: boolean }[] = [];
  try {
    const res = await fetch(`${ctx.origin}/api/zerion/transactions?address=${ctx.wallet}`, { cache: 'no-store' });
    if (res.status === 503) return { error: 'history_unavailable' };
    if (!res.ok) return { error: 'history_failed' };
    const json = await res.json();
    items = Array.isArray(json?.items) ? json.items : [];
  } catch {
    return { error: 'history_failed' };
  }

  const since = Date.now() / 1000 - days * 86400;
  const names = await contactNameMap(ctx.wallet).catch(() => new Map<string, string>());
  const swapNames = (text: string) =>
    text.replace(/0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}/g, (m) => names.get(m.toLowerCase()) ?? m);

  const picked = items
    .filter((i) => i.kind !== 'approve')                                  // approvals are noise for a payments chat
    .filter((i) => i.timestamp >= since && (kind === 'all' || i.kind === kind))
    .slice(0, limit)
    .map((i) => ({
      when: new Date(i.timestamp * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      kind: i.kind,
      summary: swapNames(`${i.title} ${i.detail} ${i.amountLabel}`.replace(/\s+/g, ' ').trim()),
      status: i.failed ? 'failed' : 'ok',
    }));
  return { count: picked.length, lookbackDays: days, items: picked };
}
