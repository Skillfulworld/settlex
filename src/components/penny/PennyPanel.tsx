"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUp, RotateCcw, X } from 'lucide-react';
import { PennyAvatar } from './PennyAvatar';
import Link from 'next/link';
import type { PennyApi } from '@/hooks/usePenny';
import { SendCard } from './PennyCards';
import { SwapCard, BridgeCard } from './PennyTradeCards';
import { CheckInCard, ContactCard } from './PennyInfoCards';
import { buildChips, buildVisitorChips } from '@/lib/penny/greeting';

/** Penny writes plain text; tidy up any markdown the AI might add. */
const plain = (t: string) =>
  t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[*-]\s+/gm, '• ').replace(/`/g, '');

const display = { fontFamily: 'var(--font-display, Space Grotesk, sans-serif)' } as const;

function Avatar({ size }: { size: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#3B82F6] bg-white"
      style={{ width: size, height: size }}
    >
      <PennyAvatar size={size - 4} />
    </span>
  );
}

const SIDE = 'lg:[html[data-penny-side=left]_&]:right-auto lg:[html[data-penny-side=left]_&]:left-6';
const PANEL = {
  // app: a tall side panel under the top bar, beside the page content (phones keep the bottom sheet)
  app: `min-[900px]:inset-x-auto min-[900px]:bottom-4 min-[900px]:top-[84px] min-[900px]:right-5 min-[900px]:h-auto min-[900px]:w-[360px] min-[900px]:rounded-[28px] lg:right-6 lg:w-[390px] ${SIDE}`,
  // landing page: a floating window in the corner
  visitor: 'lg:inset-x-auto lg:bottom-6 lg:right-6 lg:h-[580px] lg:w-[390px] lg:rounded-[28px]',
} as const;

export function PennyPanel({ onClose, penny }: { onClose: () => void; penny: PennyApi }) {
  const visitor = penny.mode === 'visitor';
  const reduce = useReducedMotion();
  // On tablets the page slides left while the chat is open, so the boxes stay visible next to Penny
  useEffect(() => {
    if (visitor) return;
    document.documentElement.dataset.pennyOpen = 'true';
    return () => { delete document.documentElement.dataset.pennyOpen; };
  }, [visitor]);
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chips = useMemo(() => (visitor ? buildVisitorChips() : buildChips()), [visitor]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'end' });
  }, [penny.messages, penny.loading, reduce]);

  // Esc closes; lock page scroll behind the sheet on phones
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const small = window.matchMedia('(max-width: 1023px)').matches;
    const prev = document.body.style.overflow;
    if (small) document.body.style.overflow = 'hidden';
    if (!small && penny.ready) inputRef.current?.focus();
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (text: string) => {
    if (!text.trim() || penny.loading) return;
    setDraft('');
    void penny.send(text);
  };

  const onlyGreeting = penny.messages.length === 1;

  return (
    <>
      <motion.div
        className={`fixed inset-0 z-[55] bg-black/25 ${visitor ? 'lg:hidden' : 'min-[900px]:hidden'}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        aria-hidden
      />
      <motion.section
        role="dialog"
        aria-label="Chat with Penny"
        className={`fixed inset-x-0 bottom-0 z-[60] flex h-[85dvh] flex-col overflow-hidden rounded-t-[28px] border border-[#E7E5F6] bg-white shadow-[0_24px_60px_rgba(22,51,79,0.22)] ${visitor ? PANEL.visitor : PANEL.app}`}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 32 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: 32 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
      >
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-[#E7E5F6] bg-white px-4 py-3">
          <Avatar size={44} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-bold leading-tight tracking-[-0.01em] text-[#111827]" style={display}>Penny</h2>
            <p className="truncate text-xs text-[#5A6178]">{visitor ? 'Ask me about SettleX' : 'Your SettleX payment helper'}</p>
          </div>
          <button
            type="button"
            onClick={penny.clear}
            aria-label="Start a new chat"
            title="New chat"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#5A6178] transition-colors hover:bg-[#F3F2FF] hover:text-[#111827]"
          >
            <RotateCcw size={18} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#5A6178] transition-colors hover:bg-[#F3F2FF] hover:text-[#111827]"
          >
            <X size={20} />
          </button>
        </header>

        {/* Messages */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#F6F5FF] px-4 py-4" aria-live="polite">
          {penny.messages.map((m) =>
            m.swapCard ? (
              <SwapCard
                key={m.id}
                card={m.swapCard}
                onConfirm={() => void penny.confirmSwap(m.id)}
                onCancel={() => penny.cancelSwap(m.id)}
                onRefresh={() => void penny.refreshSwap(m.id)}
                onSwitchRoute={(r) => penny.switchSwapRoute(m.id, r)}
              />
            ) : m.bridgeCard ? (
              <BridgeCard
                key={m.id}
                card={m.bridgeCard}
                onConfirm={() => void penny.confirmBridge(m.id)}
                onCancel={() => penny.cancelBridge(m.id)}
                onRetry={() => penny.retryBridge(m.id)}
              />
            ) : m.checkinCard ? (
              <CheckInCard
                key={m.id}
                card={m.checkinCard}
                onConfirm={() => void penny.confirmCheckIn(m.id)}
                onCancel={() => penny.cancelCheckIn(m.id)}
                onRetry={() => penny.retryCheckIn(m.id)}
              />
            ) : m.contactCard ? (
              <ContactCard key={m.id} card={m.contactCard} />
            ) : m.card ? (
              <SendCard
                key={m.id}
                card={m.card}
                onConfirm={() => void penny.confirmCard(m.id)}
                onCancel={() => penny.cancelCard(m.id)}
                onRetry={() => penny.retryCard(m.id)}
              />
            ) : m.role === 'penny' ? (
              <div key={m.id}>
                <div className="flex items-end gap-2">
                  <Avatar size={30} />
                  <div
                    className={`max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-[14px] leading-relaxed ${
                      m.tone === 'error'
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                        : 'border-[#E7E5F6] bg-white text-[#111827]'
                    }`}
                  >
                    {plain(m.text)}
                  </div>
                </div>
                {m.choices && m.choices.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2 pl-10">
                    {m.choices.map((c) => (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => void penny.choose(m.id, c)}
                        className="min-h-[36px] rounded-full border border-[#D6D3FF] bg-white px-3.5 text-[13px] font-medium text-[#4F46E5] transition-colors hover:bg-[#EEF0FF]"
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#6D5DF6] px-3.5 py-2.5 text-[14px] leading-relaxed text-white">
                  {m.text}
                </div>
              </div>
            ),
          )}

          {onlyGreeting && penny.ready && chips.length > 0 && (
            <div className="flex flex-wrap gap-2 pl-10">
              {chips.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => (c.send ? submit(c.text) : (setDraft(c.text), inputRef.current?.focus()))}
                  className="min-h-[36px] rounded-full border border-[#D6D3FF] bg-white px-3.5 text-[13px] font-medium text-[#4F46E5] transition-colors hover:bg-[#EEF0FF]"
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {penny.loading && (
            <div className="flex items-end gap-2">
              <Avatar size={30} />
              <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-[#E7E5F6] bg-white px-4 py-3" aria-label="Penny is typing">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8A90A8] motion-reduce:animate-none"
                    style={{ animationDelay: `${i * 140}ms` }}
                  />
                ))}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input area */}
        <footer className="border-t border-[#E7E5F6] bg-white px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {visitor && (
            <Link
              href="/contacts"
              className="mb-2 flex h-10 w-full items-center justify-center rounded-full bg-[#111827] text-[14px] font-semibold text-white transition-colors hover:bg-black"
            >
              Launch the app for full services
            </Link>
          )}
          {!penny.connected ? (
            <button
              type="button"
              onClick={() => void penny.connectWallet()}
              className="h-11 w-full rounded-full bg-[#6D5DF6] text-[15px] font-semibold text-white transition-colors hover:bg-[#5B4BE0]"
            >
              Connect wallet to chat with Penny
            </button>
          ) : !penny.ready ? (
            <button
              type="button"
              disabled={penny.isSigningIn}
              onClick={() => void penny.signIn()}
              className="h-11 w-full rounded-full bg-[#6D5DF6] text-[15px] font-semibold text-white transition-colors hover:bg-[#5B4BE0] disabled:opacity-60"
            >
              {penny.isSigningIn ? 'Signing you in...' : 'Sign in with your wallet to chat'}
            </button>
          ) : (
            <form
              onSubmit={(e) => { e.preventDefault(); submit(draft); }}
              className="flex items-center gap-2"
            >
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                placeholder={visitor ? "Ask about SettleX" : "Ask Penny anything"}
                aria-label="Message Penny"
                className="h-11 min-w-0 flex-1 rounded-full border border-[#E7E5F6] bg-[#F9FAFB] px-4 text-base text-[#111827] outline-none placeholder:text-[#8A90A8] focus:border-[#6D5DF6] focus:bg-white lg:text-[14px]"
              />
              <button
                type="submit"
                disabled={!draft.trim() || penny.loading}
                aria-label="Send message"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#6D5DF6] text-white transition-colors hover:bg-[#5B4BE0] disabled:bg-[#D1D5DB]"
              >
                <ArrowUp size={20} />
              </button>
            </form>
          )}
          <p className="mt-2 px-1 text-center text-[10.5px] leading-snug text-[#8A90A8]">
            {visitor
              ? "Penny uses an AI service and can make mistakes. For anything involving your wallet, launch the app."
              : "Penny uses an AI service, so please don't share private info. She can make mistakes, so check details before you confirm anything."}
          </p>
        </footer>
      </motion.section>
    </>
  );
}
