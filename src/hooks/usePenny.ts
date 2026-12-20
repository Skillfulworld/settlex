"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactContext';
import { readBalances, type TokenBalance } from '@/lib/penny/balances';
import { buildGreeting, buildVisitorGreeting } from '@/lib/penny/greeting';

export interface PennyMessage {
  id: string;
  role: 'user' | 'penny';
  text: string;
  tone?: 'normal' | 'error';
}

const GREETING_ID = 'greeting';
const MAX_KEPT = 40;
const MAX_INPUT = 500;
const storeKey = (wallet: string) => `penny_chat_${wallet.toLowerCase()}`;
const newId = () => Math.random().toString(36).slice(2, 11);
const VISITOR_KEY = 'penny_chat_visitor';
const greeting = (mode: PennyMode): PennyMessage => ({ id: GREETING_ID, role: 'penny', text: mode === 'visitor' ? buildVisitorGreeting() : buildGreeting() });

/** 'app' = signed-in wallet inside the app. 'visitor' = landing page, information only. */
export type PennyMode = 'app' | 'visitor';

const ERRORS: Record<string, string> = {
  not_configured: "I'm not switched on yet. Please check back soon!",
  busy: "I'm a little overloaded right now. Give me a minute and try again.",
  limit: "That's all my chats for today. Come back tomorrow and I'll be ready!",
  failed: 'Oops, something went wrong on my side. Please try again.',
  unauthorized: 'Your sign-in has expired. Please reconnect your wallet and try again.',
};

export function usePenny(mode: PennyMode = 'app') {
  const { walletAddress, connectWallet } = useWallet();
  const { sessionToken, signIn, isSigningIn } = useAuth();
  const { contacts } = useContacts();

  const [messages, setMessages] = useState<PennyMessage[]>([greeting(mode)]);
  const [loading, setLoading] = useState(false);
  const loadedFor = useRef<string | null>(null);
  const balanceCache = useRef<{ wallet: string; at: number; data: TokenBalance[] } | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // Chats are kept per wallet (or per visitor) for this browser session only
  useEffect(() => {
    if (mode === 'app' && !walletAddress) { loadedFor.current = null; setMessages([greeting(mode)]); return; }
    const key = mode === 'visitor' ? VISITOR_KEY : storeKey(walletAddress as string);
    let restored: PennyMessage[] | null = null;
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) restored = parsed;
      }
    } catch { /* ignore */ }
    setMessages(restored ?? [greeting(mode)]);
    loadedFor.current = mode === 'visitor' ? VISITOR_KEY : (walletAddress as string).toLowerCase();
  }, [walletAddress, mode]);

  useEffect(() => {
    const id = mode === 'visitor' ? VISITOR_KEY : walletAddress?.toLowerCase();
    if (!id || loadedFor.current !== id) return;
    try { sessionStorage.setItem(mode === 'visitor' ? VISITOR_KEY : storeKey(walletAddress as string), JSON.stringify(messages.slice(-MAX_KEPT))); } catch { /* ignore */ }
  }, [messages, walletAddress, mode]);

  const getBalances = useCallback(async (): Promise<TokenBalance[]> => {
    if (!walletAddress) return [];
    const c = balanceCache.current;
    if (c && c.wallet === walletAddress && Date.now() - c.at < 30_000) return c.data;
    const data = await readBalances(walletAddress);
    balanceCache.current = { wallet: walletAddress, at: Date.now(), data };
    return data;
  }, [walletAddress]);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, MAX_INPUT);
    if (!text || loading) return;
    if (mode === 'app' && (!walletAddress || !sessionToken)) return;

    const userMsg: PennyMessage = { id: newId(), role: 'user', text };
    setMessages((m) => [...m, userMsg]);
    setLoading(true);
    try {
      const history = [...messagesRef.current, userMsg]
        .filter((m) => m.id !== GREETING_ID && m.tone !== 'error')
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));
      const res = mode === 'visitor'
        ? await fetch('/api/penny/info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: history }),
          })
        : await fetch('/api/penny/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
            body: JSON.stringify({
              messages: history,
              context: { contactNames: (contacts as { name?: string }[]).map((c) => c.name ?? '').filter(Boolean), balances: await getBalances() },
            }),
          });
      const json = await res.json().catch(() => ({}));
      if (res.ok && typeof json.reply === 'string') {
        setMessages((m) => [...m, { id: newId(), role: 'penny', text: json.reply }]);
      } else {
        const msg = ERRORS[json?.error as string] ?? 'Oops, something went wrong on my side. Please try again.';
        setMessages((m) => [...m, { id: newId(), role: 'penny', text: msg, tone: 'error' }]);
      }
    } catch {
      setMessages((m) => [...m, { id: newId(), role: 'penny', text: "I couldn't reach the server. Check your connection and try again.", tone: 'error' }]);
    } finally {
      setLoading(false);
    }
  }, [loading, walletAddress, sessionToken, contacts, getBalances, mode]);

  const clear = useCallback(() => setMessages([greeting(mode)]), [mode]);

  return {
    messages,
    loading,
    send,
    clear,
    mode,
    connected: mode === 'visitor' ? true : Boolean(walletAddress),
    ready: mode === 'visitor' ? true : Boolean(walletAddress && sessionToken),
    isSigningIn,
    connectWallet,
    signIn,
  };
}
