/**
 * Read-only answers about the user's own account: a contact's saved wallet addresses and the daily check-in.
 * Nothing here moves money. Addresses are shown by the browser on a card; the AI never sees them.
 */
import { findContacts, suggestions, shortAddr, type ContactLite, type PennyChoice, type WalletLite } from './sendResolve';
import type { OnChainRecord } from '@/hooks/usePoints';

const VALID = /^0x[a-fA-F0-9]{40}$/;

// ── Contact details ────────────────────────────────────────────────────────────

export interface ContactCardData {
  kind: 'contact';
  contactId: string;
  name: string;
  wallets: { label: string; address: string; isDefault: boolean }[];
  createdAt: number;
}

export type LookupResolution =
  | { type: 'text'; text: string }
  | { type: 'choices'; text: string; choices: PennyChoice[] }
  | { type: 'card'; card: ContactCardData };

export function contactCardFor(contact: ContactLite, now = Date.now()): LookupResolution {
  const wallets = (contact.wallets ?? []).filter((w: WalletLite) => typeof w.address === 'string' && VALID.test(w.address));
  if (wallets.length === 0) return { type: 'text', text: `${contact.name} doesn't have a wallet address saved yet. You can add one from their contact page.` };
  return {
    type: 'card',
    card: {
      kind: 'contact', contactId: contact.id, name: contact.name, createdAt: now,
      wallets: wallets.map((w) => ({ label: w.name || w.provider || 'Wallet', address: w.address as string, isDefault: !!w.isDefault })),
    },
  };
}

export function resolveContactLookup(name: string, contacts: ContactLite[]): LookupResolution {
  if (contacts.length === 0) return { type: 'text', text: "You don't have any contacts saved yet. Add one from the Contacts page and I can show you their wallet." };
  const found = findContacts(name, contacts);
  if (found.length === 1) return contactCardFor(found[0]);
  if (found.length > 1) {
    const dup = new Set(found.map((c) => c.name.toLowerCase())).size < found.length;
    return {
      type: 'choices',
      text: `I found ${found.length} contacts that match "${name}". Which one do you mean?`,
      choices: found.slice(0, 6).map((c) => {
        const first = (c.wallets ?? []).find((w) => w.address && VALID.test(w.address));
        return { label: dup && first ? `${c.name} (${shortAddr(first.address as string)})` : c.name, draft: { kind: 'lookup' as const, contactId: c.id } };
      }),
    };
  }
  const near = suggestions(name, contacts).slice(0, 3);
  return near.length
    ? { type: 'choices', text: `I couldn't find "${name}" in your contacts. Did you mean one of these?`, choices: near.map((c) => ({ label: c.name, draft: { kind: 'lookup' as const, contactId: c.id } })) }
    : { type: 'text', text: `I couldn't find "${name}" in your contacts.` };
}

// ── Daily check-in ─────────────────────────────────────────────────────────────

/** Mirrors the contract's rules (see SettleXPoints.checkIn) so the card can say what the user will earn. */
const WEEKLY = [5, 6, 7, 8, 9, 10, 15];
const GRAND_PRIZE = 45;
const GRAND_PRIZE_STREAK = 30;
const COOLDOWN_S = 20 * 3600;
const STREAK_GRACE_S = 48 * 3600;

export type CheckInStatus = 'review' | 'approving' | 'confirming' | 'success' | 'error' | 'cancelled';

export interface CheckInCardData {
  kind: 'checkin';
  reward: number;       // points for today
  bonus: number;        // 30-day grand prize, when today completes it
  dayLabel: string;     // "Day 4 of 7"
  newStreak: number;
  fee: string;          // "0.01"
  status: CheckInStatus;
  txHash?: string | null;
  error?: string;
  createdAt: number;
}

export type CheckInResolution = { type: 'text'; text: string } | { type: 'card'; card: CheckInCardData };

export function buildCheckInCard(
  input: { record: OnChainRecord; canCheckIn: boolean; usdc: string | null },
  nowMs = Date.now(),
): CheckInResolution {
  const { record, canCheckIn } = input;
  const now = Math.floor(nowMs / 1000);
  if (!canCheckIn) {
    const left = Math.max(0, record.lastCheckInTimestamp + COOLDOWN_S - now);
    const hours = Math.max(1, Math.ceil(left / 3600));
    return { type: 'text', text: `You've already checked in today. You can check in again in about ${hours} hour${hours === 1 ? '' : 's'}.` };
  }
  if (input.usdc !== null && Number(input.usdc) < 0.02) {
    return { type: 'text', text: `The check-in costs 0.01 USDC plus a small network fee, and you have ${input.usdc} USDC on Arc. Add a little USDC and I'll set it up.` };
  }
  const continues = record.lastCheckInTimestamp > 0 && now <= record.lastCheckInTimestamp + STREAK_GRACE_S;
  const day = continues ? record.weekCycleDay : 0;
  const consecutive = continues ? record.consecutiveDays + 1 : 1;
  return {
    type: 'card',
    card: {
      kind: 'checkin', reward: WEEKLY[day] ?? WEEKLY[0], bonus: consecutive === GRAND_PRIZE_STREAK ? GRAND_PRIZE : 0,
      dayLabel: `Day ${day + 1} of 7`, newStreak: continues ? record.streak + 1 : 1, fee: '0.01', status: 'review', createdAt: nowMs,
    },
  };
}
