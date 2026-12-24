"use client";

import { Wallet, Plug } from 'lucide-react';

const display = { fontFamily: 'var(--font-display, inherit)' } as const;
// background + readable text colour for each avatar bubble
const TINTS = [
  { bg: '#16334F', fg: '#FFFFFF' },
  { bg: '#FFD66B', fg: '#16334F' },
  { bg: '#7EE2C0', fg: '#16334F' },
  { bg: '#FFFFFF', fg: '#5B4FE0' },
  { bg: '#FFB5D3', fg: '#7A1F4D' },
];

interface ContactLite {
  id: string;
  name?: string;
  initials?: string;
  wallets?: { provider?: string; address?: string }[];
}

function initialsOf(c: ContactLite) {
  if (c.initials) return c.initials.slice(0, 2).toUpperCase();
  const parts = (c.name ?? '?').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

/**
 * Your address book at a glance. Its own look: a violet-to-pink "sunset" card.
 * Text sits on the violet side, the avatar bubbles on the pink side, so everything stays readable.
 */
export function AddressBookCard({ contacts }: { contacts: ContactLite[] }) {
  const list = contacts ?? [];
  const wallets = list.reduce((n, c) => n + (c.wallets?.length ?? 0), 0);
  const providers = new Set(list.flatMap((c) => (c.wallets ?? []).map((w) => (w.provider ?? '').trim().toLowerCase()).filter(Boolean))).size;
  const shown = list.slice(0, 5);
  const extra = Math.max(0, list.length - shown.length);

  return (
    <section
      aria-label="Your address book"
      className="relative mb-4 overflow-hidden rounded-[28px] bg-gradient-to-br from-[#4F46E5] via-[#7C4DF0] to-[#E8559F] p-5 text-white shadow-[0_16px_36px_rgba(124,77,240,0.30)]"
    >
      {/* soft light rings and dots */}
      <div className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full border-[18px] border-white/10" />
      <div className="pointer-events-none absolute -bottom-14 left-1/3 h-36 w-36 rounded-full bg-[#FFD66B] opacity-[0.16]" />
      <div className="pointer-events-none absolute bottom-6 right-6 h-3 w-3 rounded-full bg-white/50" />

      <div className="relative flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80">Address book</p>
          <p className="mt-1 text-[40px] font-bold leading-none tabular-nums" style={display}>
            {list.length}
            <span className="ml-2 text-[15px] font-semibold text-white/85">{list.length === 1 ? 'contact' : 'contacts'}</span>
          </p>
        </div>

        {shown.length > 0 && (
          <div className="flex shrink-0 items-center" aria-hidden>
            {shown.map((c, i) => {
              const t = TINTS[i % TINTS.length];
              return (
                <span
                  key={c.id}
                  className="-ml-3 flex h-11 w-11 items-center justify-center rounded-full border-[2.5px] border-white/90 text-[12px] font-bold shadow-[0_4px_10px_rgba(0,0,0,0.12)] first:ml-0"
                  style={{ background: t.bg, color: t.fg, zIndex: shown.length - i }}
                >
                  {initialsOf(c)}
                </span>
              );
            })}
            {extra > 0 && (
              <span className="-ml-3 flex h-11 w-11 items-center justify-center rounded-full border-[2.5px] border-white/90 bg-white text-[11px] font-bold text-[#5B4FE0] shadow-[0_4px_10px_rgba(0,0,0,0.12)]">+{extra}</span>
            )}
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <p className="relative mt-4 rounded-2xl bg-white/15 px-3.5 py-3 text-[13px] leading-snug text-white backdrop-blur-sm">
          Save the people you pay once, with their wallets, and sending becomes pick a name and an amount. Tap the + button to add your first contact.
        </p>
      ) : (
        <div className="relative mt-4 flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm">
            <Wallet size={14} /> {wallets} {wallets === 1 ? 'wallet' : 'wallets'} saved
          </span>
          {providers > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm">
              <Plug size={14} /> {providers} {providers === 1 ? 'wallet app' : 'wallet apps'}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
