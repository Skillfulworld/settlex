/**
 * Turns Penny's "prepare_send" request into something the user can safely review.
 * Runs in the browser, because only the browser knows the contacts and their wallet addresses.
 * The AI never sees an address: typed addresses are swapped for placeholders before the AI is asked.
 */
import { ADDRESS_PATTERN, PLACEHOLDER_RE, type SendAction } from './sendAction';

export interface WalletLite { id?: string; address?: string; name?: string; provider?: string; isDefault?: boolean }
export interface ContactLite { id: string; name: string; wallets: WalletLite[] }

export interface SendCardData {
  kind: 'send';
  contactId: string | null;
  contactName: string | null;        // null when the user typed a raw address
  walletLabel: string | null;
  address: string;
  amount: string;
  token: 'USDC';
  status: 'review' | 'sending' | 'success' | 'error' | 'cancelled';
  txHash?: string | null;
  explorerUrl?: string | null;
  error?: string;
  createdAt: number;
}

export type SendChoiceDraft =
  | { kind: 'contact'; contactId: string; amount: string }
  | { kind: 'wallet'; contactId: string; walletKey: string; amount: string };
/** "Show me this contact's wallet address" (no payment involved). */
export interface LookupChoiceDraft { kind: 'lookup'; contactId: string }
export type ChoiceDraft = SendChoiceDraft | LookupChoiceDraft;
export interface PennyChoice { label: string; draft: ChoiceDraft }

export type SendResolution =
  | { type: 'text'; text: string }
  | { type: 'choices'; text: string; choices: PennyChoice[] }
  | { type: 'card'; card: SendCardData };

export interface ResolveContext {
  contacts: ContactLite[];
  addressMap: string[];                 // addressMap[0] is the address behind ADDRESS_1, and so on
  ownAddress: string | null;
  balances: { symbol: string; amount: string }[];
}

export const CARD_LIFETIME_MS = 10 * 60 * 1000;
const VALID_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

export const shortAddr = (a: string) => (a.length > 10 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Replace every wallet address in the texts with ADDRESS_n, so addresses never go to the AI. */
export function redactAddresses(texts: string[]): { texts: string[]; map: string[] } {
  const map: string[] = [];
  const out = texts.map((t) =>
    t.replace(ADDRESS_PATTERN, (m) => {
      const lower = m.toLowerCase();
      let i = map.indexOf(lower);
      if (i === -1) { map.push(lower); i = map.length - 1; }
      return `ADDRESS_${i + 1}`;
    }),
  );
  return { texts: out, map };
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

const validWallets = (c: ContactLite) => (c.wallets ?? []).filter((w) => typeof w.address === 'string' && VALID_ADDRESS.test(w.address));
const walletKey = (w: WalletLite) => (w.id ? `id:${w.id}` : `addr:${(w.address ?? '').toLowerCase()}`);
const walletLabel = (w: WalletLite) => [w.name || w.provider || 'Wallet', shortAddr(w.address ?? '')].join(' · ');

/** Which saved contacts does this name refer to? Best match tier only. */
export function findContacts(query: string, contacts: ContactLite[]): ContactLite[] {
  const q = norm(query);
  if (!q) return [];
  const exact = contacts.filter((c) => norm(c.name) === q);
  if (exact.length) return exact;
  const firstName = contacts.filter((c) => norm(c.name).split(' ')[0] === q);
  if (firstName.length) return firstName;
  const starts = contacts.filter((c) => norm(c.name).startsWith(q));
  if (starts.length) return starts;
  if (q.length >= 3) return contacts.filter((c) => norm(c.name).includes(q));
  return [];
}

export function suggestions(query: string, contacts: ContactLite[]): ContactLite[] {
  const q = norm(query);
  return contacts
    .map((c) => ({ c, d: Math.min(...norm(c.name).split(' ').map((t) => levenshtein(t, q)), levenshtein(norm(c.name), q)) }))
    .filter((x) => x.d <= Math.max(2, Math.floor(q.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map((x) => x.c);
}

function buildCard(contact: ContactLite | null, wallet: WalletLite | null, address: string, amount: string): SendCardData {
  return {
    kind: 'send',
    contactId: contact?.id ?? null,
    contactName: contact?.name ?? null,
    walletLabel: wallet ? walletLabel(wallet) : null,
    address,
    amount,
    token: 'USDC',
    status: 'review',
    createdAt: Date.now(),
  };
}

/** Pick the wallet to pay (or ask), once the contact is known. */
function pickWallet(contact: ContactLite, amount: string, ctx: ResolveContext, ownerCheck = true): SendResolution {
  const all = validWallets(contact);
  if (all.length === 0) {
    return { type: 'text', text: `${contact.name} doesn't have a wallet address saved yet. Add one on the Contacts page and I'll set up the payment.` };
  }
  // A payment to your own wallet makes no sense, so those wallets are never offered
  const isOwn = (w: WalletLite) => !!ctx.ownAddress && w.address!.toLowerCase() === ctx.ownAddress.toLowerCase();
  const wallets = ownerCheck ? all.filter((w) => !isOwn(w)) : all;
  if (wallets.length === 0) {
    return { type: 'text', text: `${contact.name}'s saved wallet is your own, so there's nothing to send. Did you mean someone else?` };
  }
  const chosen: WalletLite | undefined = wallets.length === 1 ? wallets[0] : wallets.find((w) => w.isDefault);
  if (!chosen) {
    return {
      type: 'choices',
      text: `${contact.name} has ${wallets.length} wallets saved. Which one should I use?`,
      choices: wallets.map((w) => ({ label: walletLabel(w), draft: { kind: 'wallet', contactId: contact.id, walletKey: walletKey(w), amount } })),
    };
  }
  return { type: 'card', card: buildCard(contact, chosen, chosen.address!, amount) };
}

function checkBalance(amount: string, ctx: ResolveContext): SendResolution | null {
  const usdc = ctx.balances.find((b) => b.symbol === 'USDC');
  if (!usdc) return null;                                   // unknown balance: the wallet will catch it
  if (Number(amount) >= Number(usdc.amount)) {
    return { type: 'text', text: `You have ${usdc.amount} USDC on Arc, which isn't enough to send ${amount} USDC and cover the small network fee. Try a smaller amount.` };
  }
  return null;
}

/** First step: the AI asked for a send. */
export function resolveSend(action: SendAction, ctx: ResolveContext): SendResolution {
  const short = checkBalance(action.amount, ctx);
  if (short) return short;

  // A wallet address the user typed (the AI only saw a placeholder)
  const ph = PLACEHOLDER_RE.exec(action.recipient);
  if (ph) {
    const address = ctx.addressMap[Number(ph[1]) - 1];
    if (!address || !VALID_ADDRESS.test(address)) {
      return { type: 'text', text: "I couldn't read that wallet address. Could you paste it again?" };
    }
    if (ctx.ownAddress && address.toLowerCase() === ctx.ownAddress.toLowerCase()) {
      return { type: 'text', text: "That's your own wallet address, so there's nothing to send. Did you mean someone else?" };
    }
    // If it is a saved contact's wallet, show it as that contact
    for (const c of ctx.contacts) {
      const w = validWallets(c).find((x) => x.address!.toLowerCase() === address.toLowerCase());
      if (w) return { type: 'card', card: buildCard(c, w, w.address!, action.amount) };
    }
    return { type: 'card', card: buildCard(null, null, address, action.amount) };
  }

  const matches = findContacts(action.recipient, ctx.contacts);
  if (matches.length === 0) {
    const near = suggestions(action.recipient, ctx.contacts);
    if (near.length) {
      return {
        type: 'choices',
        text: `I couldn't find "${action.recipient}" in your contacts. Did you mean one of these?`,
        choices: near.map((c) => ({ label: c.name, draft: { kind: 'contact', contactId: c.id, amount: action.amount } })),
      };
    }
    return { type: 'text', text: `I couldn't find "${action.recipient}" in your contacts. Add them on the Contacts page first, or paste their wallet address and I'll set it up.` };
  }
  if (matches.length > 1) {
    const dupNames = new Set(matches.map((c) => norm(c.name)).filter((n, i, a) => a.indexOf(n) !== i));
    return {
      type: 'choices',
      text: `I found ${matches.length} contacts that match "${action.recipient}". Which one did you mean?`,
      choices: matches.map((c) => {
        const w = validWallets(c)[0];
        const hint = dupNames.has(norm(c.name)) && w ? ` (${shortAddr(w.address!)})` : '';
        return { label: `${c.name}${hint}`, draft: { kind: 'contact', contactId: c.id, amount: action.amount } };
      }),
    };
  }
  return pickWallet(matches[0], action.amount, ctx);
}

/** The user tapped one of the choice buttons. */
export function continueChoice(draft: SendChoiceDraft, ctx: ResolveContext): SendResolution {
  const contact = ctx.contacts.find((c) => c.id === draft.contactId);
  if (!contact) return { type: 'text', text: "I can't find that contact any more. Could you tell me who to pay again?" };
  const short = checkBalance(draft.amount, ctx);
  if (short) return short;
  if (draft.kind === 'contact') return pickWallet(contact, draft.amount, ctx);
  const wallet = validWallets(contact).find((w) => walletKey(w) === draft.walletKey);
  if (!wallet) return { type: 'text', text: "I can't find that wallet any more. Could you tell me who to pay again?" };
  if (ctx.ownAddress && wallet.address!.toLowerCase() === ctx.ownAddress.toLowerCase()) {
    return { type: 'text', text: "That wallet is your own, so there's nothing to send. Did you mean someone else?" };
  }
  return { type: 'card', card: buildCard(contact, wallet, wallet.address!, draft.amount) };
}

export const isExpired = (card: SendCardData, now = Date.now()) => card.status === 'review' && now - card.createdAt > CARD_LIFETIME_MS;
