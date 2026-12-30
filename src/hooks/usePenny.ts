"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { announcePointsChanged } from '@/lib/taskProgress';
import { useWallet, isArcMainnetChainId } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactContext';
import { readBalances, type TokenBalance } from '@/lib/penny/balances';
import { buildGreeting, buildVisitorGreeting } from '@/lib/penny/greeting';
import {
  CARD_LIFETIME_MS, continueChoice, isExpired, redactAddresses, resolveSend, shortAddr,
  type ContactLite, type PennyChoice, type ResolveContext, type SendCardData, type SendResolution,
} from '@/lib/penny/sendResolve';
import type { SendAction } from '@/lib/penny/sendAction';
import { executeSend, isUserRejection } from '@/lib/penny/exec/send';
import { executeSwap } from '@/lib/penny/exec/swap';
import { executeBridge } from '@/lib/penny/exec/bridge';
import { fetchSwapCard, selectSwapRoute, amountFromPercent, SWAP_CARD_TTL_MS, type SwapCardData, type SwapRouteKind } from '@/lib/penny/swapQuote';
import { peachSecsLeft, PEACH_MIN_SECS_LEFT } from '@/lib/peach';
import { buildBridgeCard, friendlyBridgeError, BRIDGE_CHAIN_INFO, type BridgeCardData } from '@/lib/penny/bridgeCard';
import { SWAP_TOKENS, type SwapAction, type BridgeAction, type ContactLookupAction } from '@/lib/penny/tradeActions';
import {
  buildCheckInCard, contactCardFor, resolveContactLookup,
  type CheckInCardData, type ContactCardData, type LookupResolution,
} from '@/lib/penny/accountInfo';
import { executeCheckIn } from '@/lib/penny/exec/checkin';
import { readUserRecord, readCanCheckIn, type OnChainRecord } from '@/hooks/usePoints';

export interface PennyMessage {
  id: string;
  role: 'user' | 'penny';
  text: string;
  tone?: 'normal' | 'error';
  /** A payment for the user to review and confirm */
  card?: SendCardData;
  /** Buttons that let the user answer a question ("Which Alice?") */
  choices?: PennyChoice[];
  /** A swap quote for the user to review and confirm */
  swapCard?: SwapCardData;
  /** A bridge for the user to review and confirm */
  bridgeCard?: BridgeCardData;
  /** The daily check-in for the user to review and confirm */
  checkinCard?: CheckInCardData;
  /** A contact's saved wallet address(es), shown by the app (the AI never sees them) */
  contactCard?: ContactCardData;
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
const INTERRUPTED = 'The page was closed while this was waiting. Check your wallet and the Activity page before trying again.';
const settleRestored = (list: PennyMessage[]): PennyMessage[] =>
  list.map((m) => {
    if (m.card?.status === 'sending') return { ...m, card: { ...m.card, status: 'error', error: INTERRUPTED } };
    if (m.swapCard && ['approving', 'swapping', 'refreshing'].includes(m.swapCard.status)) return { ...m, swapCard: { ...m.swapCard, status: 'error', error: INTERRUPTED } };
    if (m.checkinCard && ['approving', 'confirming'].includes(m.checkinCard.status)) return { ...m, checkinCard: { ...m.checkinCard, status: 'error', error: INTERRUPTED } };
    if (m.bridgeCard?.status === 'bridging') return { ...m, bridgeCard: { ...m.bridgeCard, status: 'error', error: INTERRUPTED } };
    return m;
  });

export function usePenny(mode: PennyMode = 'app') {
  const { walletAddress, connectWallet, adapter, chainId, refreshChain, switchToArcMainnet, walletProvider } = useWallet();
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

  const pointsCache = useRef<{ wallet: string; at: number; data: { record: OnChainRecord; canCheckIn: boolean } } | null>(null);
  const getPoints = useCallback(async (fresh = false) => {
    if (!walletAddress) return null;
    const c = pointsCache.current;
    if (!fresh && c && c.wallet === walletAddress && Date.now() - c.at < 20_000) return c.data;
    try {
      const [record, canCheckIn] = await Promise.all([readUserRecord(walletAddress), readCanCheckIn(walletAddress)]);
      pointsCache.current = { wallet: walletAddress, at: Date.now(), data: { record, canCheckIn } };
      return { record, canCheckIn };
    } catch { return null; }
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

  const showLookup = useCallback((res: LookupResolution) => {
    if (res.type === 'text') say(res.text);
    else if (res.type === 'choices') push({ id: newId(), role: 'penny', text: res.text, choices: res.choices });
    else push({ id: newId(), role: 'penny', text: '', contactCard: res.card });
  }, [push, say]);

  const updateCheckIn = useCallback((id: string, patch: Partial<CheckInCardData>) => updateMessage(id, (m) => (m.checkinCard ? { ...m, checkinCard: { ...m.checkinCard, ...patch } } : m)), [updateMessage]);

  const startCheckIn = useCallback(async (reply: string) => {
    const [pts, balances] = await Promise.all([getPoints(true), getBalances()]);
    if (!pts) { say("I couldn't read your points just now. Please try again in a moment."); return; }
    const res = buildCheckInCard({ record: pts.record, canCheckIn: pts.canCheckIn, usdc: balances.find((b) => b.symbol === 'USDC')?.amount ?? null });
    if (res.type === 'text') { say(res.text); return; }
    push({ id: newId(), role: 'penny', text: reply }, { id: newId(), role: 'penny', text: '', checkinCard: res.card });
  }, [getPoints, getBalances, say, push]);

  const startLookup = useCallback((action: ContactLookupAction, reply: string) => {
    const res = resolveContactLookup(action.name, contactsLite());
    if (res.type === 'card') push({ id: newId(), role: 'penny', text: reply });
    showLookup(res);
  }, [contactsLite, push, showLookup]);

  const updateSwap = useCallback((id: string, patch: Partial<SwapCardData>) => updateMessage(id, (m) => (m.swapCard ? { ...m, swapCard: { ...m.swapCard, ...patch } } : m)), [updateMessage]);
  const updateBridge = useCallback((id: string, patch: Partial<BridgeCardData>) => updateMessage(id, (m) => (m.bridgeCard ? { ...m, bridgeCard: { ...m.bridgeCard, ...patch } } : m)), [updateMessage]);

  /** Swaps and bridges run on a specific network: make sure the wallet is on Arc before a swap. */
  const ensureArc = useCallback(async () => {
    const current = chainId || (await refreshChain());
    if (!isArcMainnetChainId(current)) {
      const sw = await switchToArcMainnet();
      if (!sw.ok) throw Object.assign(new Error('Please switch your wallet to Arc Mainnet, then try again.'), { friendly: true });
    }
  }, [chainId, refreshChain, switchToArcMainnet]);

  /** The AI asked for a swap: check the amount against the balance, then fetch a live quote for the card. */
  const startSwap = useCallback(async (action: SwapAction, reply: string) => {
    if (!walletAddress) return;
    const balances = await getBalances();
    const have = balances.find((b) => b.symbol === action.fromToken)?.amount ?? '0';
    const amount = action.amount ?? amountFromPercent(have, action.percent as number, SWAP_TOKENS[action.fromToken]);
    if (!amount || Number(have) <= 0) { say(`You don't have any ${action.fromToken} on Arc to swap.`); return; }
    // USDC also pays the network fee on Arc, so a swap of the whole balance would not be able to go through
    const tooMuch = action.fromToken === 'USDC' ? Number(amount) >= Number(have) : Number(amount) > Number(have);
    if (tooMuch) {
      say(`You have ${have} ${action.fromToken} on Arc, which isn't enough to swap ${amount} ${action.fromToken}${action.fromToken === 'USDC' ? ' and cover the small network fee' : ''}. Try a smaller amount.`);
      return;
    }
    push({ id: newId(), role: 'penny', text: reply });
    const res = await fetchSwapCard({ fromToken: action.fromToken, toToken: action.toToken, amount, userAddress: walletAddress });
    if (!res.ok) { say(res.error); return; }
    push({ id: newId(), role: 'penny', text: '', swapCard: res.card });
  }, [walletAddress, getBalances, say, push]);

  /** The AI asked for a bridge: build the card (fee on top, balance check). No network call needed. */
  const startBridge = useCallback(async (action: BridgeAction, reply: string) => {
    const balances = await getBalances();
    const res = buildBridgeCard(action, { usdcOnArc: balances.find((b) => b.symbol === 'USDC')?.amount ?? null });
    if (res.type === 'text') { say(res.text); return; }
    push({ id: newId(), role: 'penny', text: reply }, { id: newId(), role: 'penny', text: '', bridgeCard: res.card });
  }, [getBalances, say, push]);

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
              context: await (async () => {
                const [balances, pts] = await Promise.all([getBalances(), getPoints()]);
                return {
                  contactNames: contactsLite().map((c) => c.name),
                  contactCount: contactsLite().length,
                  balances,
                  ...(pts ? { points: { total: pts.record.totalPoints, streak: pts.record.streak, canCheckIn: pts.canCheckIn, day: pts.record.weekCycleDay } } : {}),
                };
              })(),
            }),
          });
      const json = await res.json().catch(() => ({}));
      if (res.ok && typeof json.reply === 'string') {
        const action = json.action as SendAction | SwapAction | BridgeAction | { type: 'prepare_checkin' } | ContactLookupAction | undefined;
        if (mode === 'app' && action?.type === 'prepare_send') {
          const ctx: ResolveContext = { contacts: contactsLite(), addressMap: red.map, ownAddress: walletAddress, balances: await getBalances() };
          const resolution = resolveSend(action, ctx);
          // "Here is the payment" is only true when there really is a card; otherwise just give the reason
          if (resolution.type === 'card') setMessages((m) => [...m, { id: newId(), role: 'penny', text: json.reply }]);
          showResolution(resolution);
        } else if (mode === 'app' && action?.type === 'prepare_swap') {
          await startSwap(action, json.reply);
        } else if (mode === 'app' && action?.type === 'prepare_bridge') {
          await startBridge(action, json.reply);
        } else if (mode === 'app' && action?.type === 'prepare_checkin') {
          await startCheckIn(json.reply);
        } else if (mode === 'app' && action?.type === 'show_contact') {
          startLookup(action, json.reply);
        } else {
          setMessages((m) => [...m, { id: newId(), role: 'penny', text: json.reply }]);
        }
      } else {
        say(ERRORS[json?.error as string] ?? ERRORS.failed, 'error');
      }
    } catch {
      say("I couldn't reach the server. Check your connection and try again.", 'error');
    } finally {
      setLoading(false);
    }
  }, [loading, walletAddress, sessionToken, contactsLite, getBalances, getPoints, mode, say, showResolution, startSwap, startBridge, startCheckIn, startLookup]);

  /** The user tapped one of the answer buttons ("Which Alice?"). */
  const choose = useCallback(async (messageId: string, choice: PennyChoice) => {
    updateMessage(messageId, (m) => ({ ...m, choices: undefined }));
    push({ id: newId(), role: 'user', text: choice.label });
    const draft = choice.draft;
    if (draft.kind === 'lookup') {
      const found = contactsLite().find((c) => c.id === draft.contactId);
      showLookup(found ? contactCardFor(found) : { type: 'text', text: "I can't find that contact any more." });
      return;
    }
    const ctx: ResolveContext = { contacts: contactsLite(), addressMap: [], ownAddress: walletAddress, balances: await getBalances() };
    showResolution(continueChoice(draft, ctx));
  }, [updateMessage, push, contactsLite, walletAddress, getBalances, showResolution, showLookup]);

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

  // ── Swap card ──
  const getSwap = (id: string) => messagesRef.current.find((m) => m.id === id)?.swapCard;

  const refreshSwap = useCallback(async (id: string, notice?: string) => {
    const card = getSwap(id);
    if (!card || !walletAddress) return;
    updateSwap(id, { status: 'refreshing', error: undefined, notice: undefined });
    const res = await fetchSwapCard({ fromToken: card.fromToken, toToken: card.toToken, amount: card.amountIn, userAddress: walletAddress }, undefined, undefined, card.route);
    if (!res.ok) { updateSwap(id, { status: 'error', error: res.error }); return; }
    updateSwap(id, { ...res.card, ...(notice ? { notice } : {}) });
  }, [walletAddress, updateSwap]);

  const cancelSwap = useCallback((id: string) => {
    const card = getSwap(id);
    if (!card || card.status !== 'review') return;
    updateSwap(id, { status: 'cancelled' });
    say('No problem, I cancelled that swap. Nothing was swapped.');
  }, [updateSwap, say]);

  const confirmSwap = useCallback(async (id: string) => {
    const card = getSwap(id);
    if (!card || card.status !== 'review' || sendingRef.current) return;
    if (Date.now() > card.expiresAt) { await refreshSwap(id, 'That quote was a little old, so I refreshed it. Check the new numbers and confirm again.'); return; }
    if (!walletProvider || !walletAddress) { updateSwap(id, { status: 'error', error: 'Connect your wallet first, then try again.' }); return; }
    sendingRef.current = true;
    updateSwap(id, { status: 'swapping', error: undefined, notice: undefined });
    try {
      await ensureArc();
      const out = await executeSwap({
        card, provider: walletProvider, account: walletAddress,
        onProgress: (p) => updateSwap(id, { status: p }),
      });
      if (out.status === 'requote') {
        await refreshSwap(id, 'The price moved while you were approving. Check the new amounts and confirm again.');
        return;
      }
      updateSwap(id, { status: 'success', txHash: out.txHash, explorerUrl: `https://explorer.arc.io/tx/${out.txHash}` });
      say(`Done! I swapped ${card.amountIn} ${card.fromToken} for about ${card.netOut} ${card.toToken}.`);
    } catch (err) {
      if (isUserRejection(err)) {
        updateSwap(id, { status: 'cancelled' });
        say('No problem. You cancelled it in your wallet, so nothing was swapped.');
      } else {
        const friendly = (err as { friendly?: boolean }).friendly;
        const detail = (err as Error)?.message ?? '';
        // Uniswap had a problem: offer Peach (never send it automatically, the user reviews and confirms)
        const toPeach = card.route === 'uniswap' && card.peach && !friendly && peachSecsLeft(card.peach) >= PEACH_MIN_SECS_LEFT
          ? selectSwapRoute(card, 'peach') : null;
        if (toPeach) {
          updateSwap(id, {
            ...toPeach, status: 'review', error: undefined,
            notice: "The Uniswap swap didn't go through. Peach is selected now. Review it and confirm if you want to try it.",
          });
        } else {
          updateSwap(id, { status: 'error', error: friendly ? detail : `The swap didn't go through. ${detail.slice(0, 140)}`.trim() });
        }
      }
    } finally {
      sendingRef.current = false;
    }
  }, [walletProvider, walletAddress, ensureArc, refreshSwap, updateSwap, say]);

  const switchSwapRoute = useCallback((id: string, route: SwapRouteKind) => {
    const card = getSwap(id);
    if (!card || card.status !== 'review') return;
    const next = selectSwapRoute(card, route);
    if (next) updateSwap(id, { ...next, notice: undefined });
  }, [updateSwap]);

  const retrySwap = useCallback((id: string) => { void refreshSwap(id); }, [refreshSwap]);

  // ── Bridge card ──
  const getBridge = (id: string) => messagesRef.current.find((m) => m.id === id)?.bridgeCard;

  const cancelBridge = useCallback((id: string) => {
    const card = getBridge(id);
    if (!card || card.status !== 'review') return;
    updateBridge(id, { status: 'cancelled' });
    say('No problem, I cancelled that bridge. Nothing was moved.');
  }, [updateBridge, say]);

  const retryBridge = useCallback((id: string) => {
    const card = getBridge(id);
    if (!card || card.status !== 'error') return;
    updateBridge(id, { status: 'review', error: undefined, steps: undefined, createdAt: Date.now() });
  }, [updateBridge]);

  const confirmBridge = useCallback(async (id: string) => {
    const card = getBridge(id);
    if (!card || card.status !== 'review' || sendingRef.current) return;
    if (Date.now() - card.createdAt > 10 * 60_000) { updateBridge(id, { status: 'error', error: 'This bridge request expired. Ask me again and I will set it up fresh.' }); return; }
    if (!walletProvider || !walletAddress) { updateBridge(id, { status: 'error', error: 'Connect your wallet first, then try again.' }); return; }
    sendingRef.current = true;
    updateBridge(id, { status: 'bridging', error: undefined });
    try {
      const out = await executeBridge({ card, provider: walletProvider, onSteps: (steps) => updateBridge(id, { steps }) });
      updateBridge(id, { status: 'success', ...out });
      say(`Done! I bridged ${card.amount} USDC from ${BRIDGE_CHAIN_INFO[card.fromChain].label} to ${BRIDGE_CHAIN_INFO[card.toChain].label}.`);
    } catch (err) {
      if (isUserRejection(err)) {
        updateBridge(id, { status: 'cancelled' });
        say('No problem. You cancelled it in your wallet. Check your wallet and Activity in case a first step already went through.');
      } else {
        updateBridge(id, { status: 'error', error: friendlyBridgeError(err, card) });
      }
    } finally {
      sendingRef.current = false;
    }
  }, [walletProvider, walletAddress, updateBridge, say]);

  const clear = useCallback(() => setMessages([greeting(mode)]), [mode]);

  const cancelCheckIn = useCallback((id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.checkinCard;
    if (!card || card.status !== 'review') return;
    updateCheckIn(id, { status: 'cancelled' });
    say('No problem, I cancelled that. You have not checked in.');
  }, [updateCheckIn, say]);

  const retryCheckIn = useCallback((id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.checkinCard;
    if (!card || card.status !== 'error') return;
    updateCheckIn(id, { status: 'review', error: undefined, createdAt: Date.now() });
  }, [updateCheckIn]);

  /** The user confirmed the check-in card. Their wallet still has to approve each transaction. */
  const confirmCheckIn = useCallback(async (id: string) => {
    const card = messagesRef.current.find((m) => m.id === id)?.checkinCard;
    if (!card || card.status !== 'review' || sendingRef.current) return;
    if (Date.now() - card.createdAt > CARD_LIFETIME_MS) {
      updateCheckIn(id, { status: 'error', error: 'This check-in request expired. Ask me again and I will set it up fresh.' });
      return;
    }
    if (!walletProvider || !walletAddress) {
      updateCheckIn(id, { status: 'error', error: 'Connect your wallet first, then try again.' });
      return;
    }
    sendingRef.current = true;
    updateCheckIn(id, { status: 'confirming', error: undefined });
    try {
      await ensureArc();
      const before = pointsCache.current?.data.record.totalPoints ?? 0;
      const { txHash } = await executeCheckIn({ provider: walletProvider, account: walletAddress, onProgress: (p) => updateCheckIn(id, { status: p }) });
      updateCheckIn(id, { status: 'success', txHash });
      // A node can briefly return the old total, so read until the new one appears.
      let fresh = await getPoints(true);
      for (let i = 0; i < 5 && fresh && fresh.record.totalPoints <= before; i++) {
        await new Promise((r) => setTimeout(r, 700));
        fresh = await getPoints(true);
      }
      // Tell the Points page and the header so they update without a reload.
      announcePointsChanged('penny');
      const earned = card.reward + card.bonus;
      say(`Checked in! You earned ${earned} points.${fresh ? ` You're now at ${fresh.record.totalPoints} points with a ${fresh.record.streak}-day streak.` : ''}`);
    } catch (err) {
      if (isUserRejection(err)) {
        updateCheckIn(id, { status: 'cancelled' });
        say('No problem. You cancelled it in your wallet, so you have not checked in.');
      } else {
        const raw = err instanceof Error ? err.message : '';
        updateCheckIn(id, { status: 'error', error: raw && raw.length < 200 ? raw : "The check-in didn't go through. Please try again." });
      }
    } finally {
      sendingRef.current = false;
    }
  }, [walletProvider, walletAddress, ensureArc, executeCheckIn, getPoints, say, updateCheckIn]);

  return {
    messages,
    loading,
    send,
    choose,
    confirmCard,
    cancelCard,
    retryCard,
    confirmSwap,
    cancelSwap,
    retrySwap,
    refreshSwap,
    switchSwapRoute,
    confirmBridge,
    cancelBridge,
    retryBridge,
    confirmCheckIn,
    cancelCheckIn,
    retryCheckIn,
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
