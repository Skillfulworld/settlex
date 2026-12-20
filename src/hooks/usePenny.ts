"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useWallet, isArcMainnetChainId } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactContext';
import { readBalances, type TokenBalance } from '@/lib/penny/balances';
import { buildGreeting, buildVisitorGreeting } from '@/lib/penny/greeting';
import {
  continueChoice, isExpired, redactAddresses, resolveSend, shortAddr,
  type ContactLite, type PennyChoice, type ResolveContext, type SendCardData, type SendResolution,
} from '@/lib/penny/sendResolve';
import type { SendAction } from '@/lib/penny/sendAction';
import { executeSend, isUserRejection } from '@/lib/penny/exec/send';

export interface PennyMessage {
  id: string;
  role: 'user' | 'penny';
  text: string;
  tone?: 'normal' | 'error';
  /** A payment for the user to review and confirm */
  card?: SendCardData;
  /** Buttons that let the user answer a question ("Which Alice?") */
  choices?: PennyChoice[];
}

/** 'app' = signed-in wallet inside the app. 'visitor' = landing page, information only. */
export type PennyMode = 'app' | 'visitor';

const GREETING_ID = 'greeting';
const MAX_KEPT = 40;
const MAX_INPUT = 500;
const VISITOR_KEY = 'penny_chat_visitor';
const storeKey = (wallet: string) => `penny_chat_${wallet.toLowerCase()}`;
const newId = () => Math.random().toString(36).slice(2, 11);
const greeting = (mode: PennyMode): PennyMessage => ({ id: GREETING_ID, role: 'penny', text: mode === 'visitor' ? buildVisitorGreeting() : buildGreeting() });

const ERRORS: Record<string, string> = {
  not_configured: "I'm not switched on yet. Please check back soon!",
  busy: "I'm a little overloaded right now. Give me a minute and try again.",
  limit: "That's all my chats for today. Come back tomorrow and I'll be ready!",
  unauthorized: 'Your sign-in has expired. Please reconnect your wallet and try again.',
  failed: 'Oops, something went wrong on my side. Please try again.',
};

/** A card that was mid-payment when the page closed cannot be trusted: ask the user to check. */
const settleRestored = (list: PennyMessage[]): PennyMessage[] =>
  list.map((m) =>
    m.card?.status === 'sending'
      ? { ...m, card: { ...m.card, status: 'error', error: 'The page was closed while this was waiting. Check your wallet and the Activity page before trying again.' } }
      : m,
  );

export function usePenny(mode: PennyMode = 'app') {
  const { walletAddress, connectWallet, adapter, chainId, refreshChain, switchToArcMainnet } = useWallet();
  const { sessionToken, signIn, isSigningIn } = useAuth();
  const { contacts, addTransaction } = useContacts();

  const [messages, setMessages] = useState<PennyMessage[]>([greeting(mode)]);
  const [loading, setLoading] = useState(false);
  const loadedFor = useRef<string | null>(null);
  const balanceCache = useRef<{ wallet: string; at: number; data: TokenBalance[] } | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const sendingRef = useRef(false);

  // Chats are kept per wallet (or per visitor) for this browser session only
  useEffect(() => {
    if (mode === 'app' && !walletAddress) { loadedFor.current = null; setMessages([greeting(mode)]); return; }
    const key = mode === 'visitor' ? VISITOR_KEY : storeKey(walletAddress as string);
    let restored: PennyMessage[] | null = null;
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) restored = settleRestored(parsed);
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

  const push = useCallback((...msgs: PennyMessage[]) => setMessages((m) => [...m, ...msgs]), []);
  const say = useCallback((text: string, tone?: 'normal' | 'error') => push({ id: newId(), role: 'penny', text, tone }), [push]);
  const updateMessage = useCallback((id: string, patch: (m: PennyMessage) => PennyMessage) => setMessages((list) => list.map((m) => (m.id === id ? patch(m) : m))), []);
  const updateCard = useCallback((id: string, patch: Partial<SendCardData>) => updateMessage(id, (m) => (m.card ? { ...m, card: { ...m.card, ...patch } } : m)), [updateMessage]);

  const contactsLite = useCallback((): ContactLite[] => (contacts as { id?: string; name?: string; wallets?: ContactLite['wallets'] }[])
    .filter((c) => c.id && c.name)
    .map((c) => ({ id: String(c.id), name: String(c.name), wallets: Array.isArray(c.wallets) ? c.wallets : [] })), [contacts]);

  const showResolution = useCallback((res: SendResolution) => {
    if (res.type === 'text') say(res.text);
    else if (res.type === 'choices') push({ id: newId(), role: 'penny', text: res.text, choices: res.choices });
    else push({ id: newId(), role: 'penny', text: '', card: res.card });
  }, [push, say]);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, MAX_INPUT);
    if (!text || loading) return;
    if (mode === 'app' && (!walletAddress || !sessionToken)) return;

    const userMsg: PennyMessage = { id: newId(), role: 'user', text };
    setMessages((m) => [...m, userMsg]);
    setLoading(true);
    try {
      const kept = [...messagesRef.current, userMsg]
        .filter((m) => m.id !== GREETING_ID && m.tone !== 'error' && m.text)
        .slice(-12);
      // Wallet addresses typed in the chat never go to the AI: they become ADDRESS_1, ADDRESS_2 ...
      const red = redactAddresses(kept.map((m) => m.text));
      const history = kept.map((m, i) => ({ role: m.role, text: red.texts[i] }));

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
              context: { contactNames: contactsLite().map((c) => c.name), balances: await getBalances() },
            }),
          });
      const json = await res.json().catch(() => ({}));
      if (res.ok && typeof json.reply === 'string') {
        setMessages((m) => [...m, { id: newId(), role: 'penny', text: json.reply }]);
        const action = json.action as SendAction | undefined;
        if (mode === 'app' && action?.type === 'prepare_send') {
          const ctx: ResolveContext = { contacts: contactsLite(), addressMap: red.map, ownAddress: walletAddress, balances: await getBalances() };
          showResolution(resolveSend(action, ctx));
        }
      } else {
        say(ERRORS[json?.error as string] ?? ERRORS.failed, 'error');
      }
    } catch {
      say("I couldn't reach the server. Check your connection and try again.", 'error');
    } finally {
      setLoading(false);
    }
  }, [loading, walletAddress, sessionToken, contactsLite, getBalances, mode, say, showResolution]);

  /** The user tapped one of the answer buttons ("Which Alice?"). */
  const choose = useCallback(async (messageId: string, choice: PennyChoice) => {
    updateMessage(messageId, (m) => ({ ...m, choices: undefined }));
    push({ id: newId(), role: 'user', text: choice.label });
    const ctx: ResolveContext = { contacts: contactsLite(), addressMap: [], ownAddress: walletAddress, balances: await getBalances() };
    showResolution(continueChoice(choice.draft, ctx));
  }, [updateMessage, push, contactsLite, walletAddress, getBalances, showResolution]);

  const cancelCard = useCallback((id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.card;
    if (!card || card.status !== 'review') return;
    updateCard(id, { status: 'cancelled' });
    say('No problem, I cancelled that. Nothing was sent.');
  }, [updateCard, say]);

  const retryCard = useCallback((id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.card;
    if (!card || card.status !== 'error') return;
    updateCard(id, { status: 'review', error: undefined, createdAt: Date.now() });
  }, [updateCard]);

  /** The user confirmed the card. Their wallet still has to approve the transaction. */
  const confirmCard = useCallback(async (id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.card;
    if (!card || card.status !== 'review' || sendingRef.current) return;
    if (isExpired(card)) {
      updateCard(id, { status: 'error', error: 'This payment request expired. Ask me again and I will set it up fresh.' });
      return;
    }
    if (!adapter || !walletAddress) {
      updateCard(id, { status: 'error', error: 'Connect your wallet first, then try again.' });
      return;
    }
    sendingRef.current = true;
    updateCard(id, { status: 'sending', error: undefined });
    try {
      const current = chainId || (await refreshChain());
      if (!isArcMainnetChainId(current)) {
        const sw = await switchToArcMainnet();
        if (!sw.ok) throw Object.assign(new Error('Please switch your wallet to Arc Mainnet, then try again.'), { friendly: true });
      }
      const result = await executeSend({ adapter, to: card.address, amount: card.amount });
      updateCard(id, { status: 'success', txHash: result.txHash, explorerUrl: result.explorerUrl });
      const who = card.contactName ?? shortAddr(card.address);
      addTransaction({
        id: result.txHash || `tx-${Date.now()}`,
        amount: `${card.amount} USDC`,
        status: 'Success',
        type: 'sent',
        contact: who,
        ...(card.contactId ? { contactId: card.contactId } : {}),
        date: 'Just now',
      });
      say(`Done! I sent ${card.amount} USDC to ${who}.`);
    } catch (err) {
      if (isUserRejection(err)) {
        updateCard(id, { status: 'cancelled' });
        say('No problem. You cancelled it in your wallet, so nothing was sent.');
      } else {
        const friendly = (err as { friendly?: boolean }).friendly;
        const detail = (err as Error)?.message ?? '';
        updateCard(id, { status: 'error', error: friendly ? detail : `The payment didn't go through. ${detail.slice(0, 140)}`.trim() });
      }
    } finally {
      sendingRef.current = false;
    }
  }, [adapter, walletAddress, chainId, refreshChain, switchToArcMainnet, updateCard, addTransaction, say]);

  const clear = useCallback(() => setMessages([greeting(mode)]), [mode]);

  return {
    messages,
    loading,
    send,
    choose,
    confirmCard,
    cancelCard,
    retryCard,
    clear,
    mode,
    connected: mode === 'visitor' ? true : Boolean(walletAddress),
    ready: mode === 'visitor' ? true : Boolean(walletAddress && sessionToken),
    isSigningIn,
    connectWallet,
    signIn,
  };
}

export type PennyApi = ReturnType<typeof usePenny>;
