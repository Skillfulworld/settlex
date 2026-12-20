"use client";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  loadTransactions, saveTransactions,
  loadGuestContacts, saveGuestContacts,
  loadWalletContacts, saveWalletContacts,
  loadTombstones, saveTombstones,
  loadLastSynced, saveLastSynced,
  dedupeById,
} from '@/lib/storage';
import { mergeContacts, type RemoteContact } from '@/lib/contactsSync';
import {
  decideProfileSync, profilePatchBody, readLocalProfile, writeLocalProfile,
  PROFILE_CHANGED_EVENT, PROFILE_UPDATED_EVENT,
} from '@/lib/profileSync';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';

/**
 * Contacts are local-first: screens read and write the browser copy (kept per
 * wallet). When the wallet is signed in, that copy is synced with the server in
 * the background so contacts follow the wallet across devices. If the server is
 * unreachable, nothing changes for the user.
 */

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

const ContactContext = createContext<any>(null);

const now = () => Date.now();
const touch = (c: any) => ({ ...c, updatedAt: now() });
const newId = () => Math.random().toString(36).substr(2, 9);

export const ContactProvider = ({ children }: { children: React.ReactNode }) => {
  const { walletAddress } = useWallet();
  const { sessionToken, signOut, signIn } = useAuth();
  const bucket = walletAddress ? walletAddress.toLowerCase() : 'guest';

  const [contacts, setContacts] = useState<any[]>([]);
  const [tombstones, setTombstones] = useState<Record<string, number>>({});
  const [loadedBucket, setLoadedBucket] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<any[]>(() => loadTransactions());
  const [toasts, setToasts] = useState<any[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [changeTick, setChangeTick] = useState(0);

  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const tombsRef = useRef(tombstones);
  tombsRef.current = tombstones;
  const bucketRef = useRef(bucket);
  bucketRef.current = bucket;
  const syncingRef = useRef(false);
  const autoSyncedRef = useRef('');

  // ── Load this wallet's contacts when the wallet changes ────────────────────
  useEffect(() => {
    let list: any[] = [];
    let tombs: Record<string, number> = {};
    let movedFromGuest = false;
    if (!walletAddress) {
      list = dedupeById(loadGuestContacts());
      setLastSyncedAt(null);
    } else {
      list = dedupeById(loadWalletContacts(bucket) ?? []);
      // Contacts saved while no wallet was connected (or kept from before per-wallet
      // storage) move into this wallet so nothing is left behind.
      const guest = loadGuestContacts();
      if (guest.length > 0) {
        const have = new Set(list.map((c) => String(c.id)));
        const stamp = now();
        const add = guest.filter((c) => !have.has(String(c.id))).map((c) => ({ ...c, updatedAt: c.updatedAt || stamp }));
        if (add.length > 0) { list = dedupeById([...list, ...add]); movedFromGuest = true; }
        saveWalletContacts(bucket, list);   // write first, then clear the guest copy
        saveGuestContacts([]);
      }
      tombs = loadTombstones(bucket);
      setLastSyncedAt(loadLastSynced(bucket));
    }
    setContacts(list);
    setTombstones(tombs);
    setLoadedBucket(bucket);
    setSyncStatus('idle');
    if (movedFromGuest) setChangeTick((t) => t + 1);   // upload them soon
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress]);

  // ── Persist locally (only once the right bucket is loaded) ─────────────────
  useEffect(() => {
    if (loadedBucket !== bucket) return;
    if (bucket === 'guest') saveGuestContacts(contacts);
    else saveWalletContacts(bucket, contacts);
  }, [contacts, loadedBucket, bucket]);

  useEffect(() => {
    if (loadedBucket !== bucket || bucket === 'guest') return;
    saveTombstones(bucket, tombstones);
  }, [tombstones, loadedBucket, bucket]);

  useEffect(() => {
    saveTransactions(transactions);
  }, [transactions]);

  const addToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  };

  // Every user edit goes through here so it is timestamped and queued for sync.
  const mutate = (fn: (prev: any[]) => any[]) => {
    setContacts(fn);
    setChangeTick((t) => t + 1);
  };

  const updateContact = (id: string, updates: any) => {
    mutate((prev) => prev.map((c) => (c.id === id ? touch({ ...c, ...updates }) : c)));
    addToast('Contact updated');
  };

  const updateContactWallets = (contactId: string, updater: (contact: any) => any) => {
    mutate((prev) => prev.map((contact) => (contact.id !== contactId ? contact : touch(updater(contact)))));
  };

  const addContact = (contact: any) => {
    const newContact = {
      ...contact,
      id: newId(),
      initials: contact.name.split(' ').map((n: string) => n[0]).join('').toUpperCase(),
      wallets: [],
      health: ['Fresh Wallet'],
      transactions: [],
      updatedAt: now(),
    };
    mutate((prev) => [...prev, newContact]);
    addToast('Contact added');
    return newContact.id;
  };

  const deleteContact = (id: string) => {
    setTombstones((t) => ({ ...t, [id]: now() }));
    mutate((prev) => prev.filter((c) => c.id !== id));
    addToast('Contact deleted', 'info');
  };

  const addWallet = (contactId: string, wallet: any) => {
    mutate((prev) => prev.map((c) => {
      if (c.id !== contactId) return c;
      const newWallet = { ...wallet, id: newId() };
      const updatedWallets = wallet.isDefault
        ? c.wallets.map((w: any) => ({ ...w, isDefault: false })).concat(newWallet)
        : c.wallets.concat(newWallet);
      return touch({ ...c, wallets: updatedWallets, defaultProvider: wallet.isDefault ? wallet.provider : c.defaultProvider });
    }));
    addToast('Wallet added');
  };

  const updateWallet = (contactId: string, walletId: string, updates: any) => {
    updateContactWallets(contactId, (contact) => {
      const nextWallets = contact.wallets.map((wallet: any) => (wallet.id !== walletId ? wallet : { ...wallet, ...updates }));
      const normalizedWallets = updates.isDefault
        ? nextWallets.map((wallet: any) => ({ ...wallet, isDefault: wallet.id === walletId }))
        : nextWallets;
      const nextDefaultProvider = updates.isDefault
        ? normalizedWallets.find((wallet: any) => wallet.id === walletId)?.provider || contact.defaultProvider
        : contact.defaultProvider;
      return { ...contact, wallets: normalizedWallets, defaultProvider: nextDefaultProvider };
    });
    addToast('Wallet updated');
  };

  const deleteWallet = (contactId: string, walletId: string) => {
    updateContactWallets(contactId, (contact) => {
      const removed = contact.wallets.find((wallet: any) => wallet.id === walletId);
      let nextWallets = contact.wallets.filter((wallet: any) => wallet.id !== walletId);
      // If the default wallet was removed, the next one becomes the default
      if (removed?.isDefault && nextWallets.length > 0 && !nextWallets.some((wallet: any) => wallet.isDefault)) {
        nextWallets = nextWallets.map((wallet: any, i: number) => (i === 0 ? { ...wallet, isDefault: true } : wallet));
      }
      const nextDefaultProvider = nextWallets.length > 0 && contact.defaultProvider === contact.wallets.find((wallet: any) => wallet.id === walletId)?.provider
        ? nextWallets[0].provider
        : contact.defaultProvider;
      return { ...contact, wallets: nextWallets, defaultProvider: nextDefaultProvider };
    });
    addToast('Wallet deleted', 'info');
  };

  const setDefaultWallet = (contactId: string, walletId: string) => {
    updateContactWallets(contactId, (contact) => {
      const nextWallets = contact.wallets.map((wallet: any) => ({ ...wallet, isDefault: wallet.id === walletId }));
      const selectedWallet = nextWallets.find((wallet: any) => wallet.id === walletId);
      return { ...contact, wallets: nextWallets, defaultProvider: selectedWallet?.provider || contact.defaultProvider };
    });
    addToast('Default wallet updated');
  };

  const addTransaction = (transaction: any) => {
    const nextTransaction = {
      ...transaction,
      id: transaction.id || `tx-${Date.now()}`,
      date: transaction.date || 'Just now',
      status: transaction.status || 'Success',
    };

    setTransactions((prev) => [...prev, nextTransaction]);
    addToast('Transaction successful');

    // Local history only: not synced, so it does not bump the contact's edit time.
    if (transaction.contactId) {
      setContacts((prev) => prev.map((contact) => {
        if (contact.id !== transaction.contactId) return contact;
        return {
          ...contact,
          transactions: [
            ...(contact.transactions || []),
            { ...nextTransaction, contact: contact.name, wallet: transaction.wallet || contact.defaultProvider },
          ],
        };
      }));
    }
  };

  const resetTransactions = (nextTransactions: any[]) => {
    setTransactions(nextTransactions);
  };

  // ── Server sync (contacts + profile) ───────────────────────────────────────
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const lastAttemptRef = useRef(0);

  // Profile (username + picture): push this device's edits, or pull a newer copy from another device.
  const syncProfile = async (wallet: string, auth: Record<string, string>): Promise<string | null> => {
    const res = await fetch('/api/profile', { headers: auth, cache: 'no-store' });
    if (res.status === 401) throw new Error('401');
    if (!res.ok) throw new Error(`profile load failed (${res.status})`);
    const server = await res.json();
    const local = readLocalProfile(wallet);
    const action = decideProfileSync(local, server);

    if (action === 'push') {
      const body = profilePatchBody(local);
      if (Object.keys(body).length === 0) return null;
      const put = await fetch('/api/profile', { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (put.status === 401) throw new Error('401');
      if (put.status === 409) return 'That username is already taken. Pick another one in your profile.';
      if (!put.ok) {
        const j = await put.json().catch(() => ({}));
        return typeof j.error === 'string' ? j.error : 'Could not save your profile.';
      }
      const saved = await put.json();
      writeLocalProfile(wallet, { ...local, dirty: false, serverUpdatedAt: saved.updated_at ?? null });
    } else if (action === 'pull') {
      writeLocalProfile(wallet, {
        username: server.username ?? local.username ?? '',
        avatar: server.avatar_url ?? local.avatar ?? null,
        dirty: false,
        serverUpdatedAt: server.updated_at ?? null,
      });
      window.dispatchEvent(new Event(PROFILE_UPDATED_EVENT));
    }
    return null;
  };

  const syncNow = useCallback(async (opts?: { manual?: boolean }): Promise<boolean> => {
    const myBucket = bucket;
    if (!walletAddress || !sessionToken || loadedBucket !== myBucket) return false;
    if (syncingRef.current) return false;
    syncingRef.current = true;
    lastAttemptRef.current = now();
    setSyncStatus('syncing');
    setSyncMessage(null);
    const auth = { Authorization: `Bearer ${sessionToken}` };
    try {
      const res = await fetch('/api/contacts', { headers: auth, cache: 'no-store' });
      if (res.status === 401) {
        // Session expired: sign in again; the automatic sync runs once that completes.
        setSyncStatus('idle');
        await signOut().catch(() => {});
        signIn().catch(() => {});
        return false;
      }
      if (!res.ok) throw new Error(`load failed (${res.status})`);
      const { contacts: remote } = (await res.json()) as { contacts: RemoteContact[] };
      if (bucketRef.current !== myBucket) return false;

      const snapshotTombs = tombsRef.current;
      const result = mergeContacts(contactsRef.current, snapshotTombs, remote);
      if (result.changedLocal) {
        // Re-run the merge against the very latest list so an edit made while we were
        // talking to the server is never overwritten by an older snapshot.
        setContacts((prev) => dedupeById(mergeContacts(prev, tombsRef.current, remote).contacts));
      }
      // Keep any delete the user made after the snapshot was taken
      setTombstones((prev) => {
        const next = { ...result.tombstones };
        for (const [id, ts] of Object.entries(prev)) if (!(id in snapshotTombs)) next[id] = ts;
        return next;
      });

      for (let i = 0; i < result.push.length; i += 200) {
        const put = await fetch('/api/contacts', {
          method: 'PUT',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ contacts: result.push.slice(i, i + 200) }),
        });
        if (!put.ok) throw new Error(`save failed (${put.status})`);
      }

      // Profile: a problem here (for example a taken username) never blocks contacts
      let profileProblem: string | null = null;
      try {
        profileProblem = await syncProfile(myBucket, auth);
      } catch (err) {
        if (err instanceof Error && err.message === '401') throw err;
        console.error('[profile sync]', err);
        profileProblem = 'Could not update your profile. Try again.';
      }

      const ts = now();
      saveLastSynced(myBucket, ts);
      setLastSyncedAt(ts);
      if (profileProblem) {
        setSyncStatus('error');
        setSyncMessage(profileProblem);
        if (opts?.manual) addToast(profileProblem, 'error');
        return false;
      }
      setSyncStatus('synced');
      if (opts?.manual) addToast('User info updated');
      return true;
    } catch (err) {
      console.error('[contacts sync]', err);
      setSyncStatus('error');
      if (opts?.manual) addToast('Could not update. Try again.', 'error');
      return false;
    } finally {
      syncingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, sessionToken, loadedBucket, bucket]);

  const syncNowRef = useRef(syncNow);
  syncNowRef.current = syncNow;

  // Once per session (per wallet + session token) after sign-in
  useEffect(() => {
    if (!walletAddress || !sessionToken || loadedBucket !== bucket) return;
    const key = `${bucket}:${sessionToken}`;
    if (autoSyncedRef.current === key) return;
    autoSyncedRef.current = key;
    syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, sessionToken, loadedBucket]);

  // A few seconds after the user edits something (contacts or profile)
  useEffect(() => {
    if (changeTick === 0 || !walletAddress || !sessionToken) return;
    const timer = setTimeout(() => {
      if (syncingRef.current) { setChangeTick((t) => t + 1); return; }
      syncNowRef.current();
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeTick]);

  // The profile page tells us when this device saved a new profile
  useEffect(() => {
    const onProfileChanged = () => setChangeTick((t) => t + 1);
    window.addEventListener(PROFILE_CHANGED_EVENT, onProfileChanged);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, onProfileChanged);
  }, []);

  // Pick up changes made on another device: when you come back to this tab, and once a minute while it is open
  useEffect(() => {
    if (!walletAddress || !sessionToken) return;
    const tryPull = () => {
      if (document.visibilityState !== 'visible') return;
      if (now() - lastAttemptRef.current < 15000) return;
      syncNowRef.current();
    };
    window.addEventListener('focus', tryPull);
    document.addEventListener('visibilitychange', tryPull);
    const interval = setInterval(tryPull, 60000);
    return () => {
      window.removeEventListener('focus', tryPull);
      document.removeEventListener('visibilitychange', tryPull);
      clearInterval(interval);
    };
  }, [walletAddress, sessionToken]);

  return (
    <ContactContext.Provider value={{
      contacts,
      transactions,
      toasts,
      addToast,
      updateContact,
      addContact,
      deleteContact,
      addWallet,
      updateWallet,
      deleteWallet,
      setDefaultWallet,
      addTransaction,
      resetTransactions,
      syncNow,
      syncStatus,
      syncMessage,
      lastSyncedAt,
      isLoaded: loadedBucket === bucket,
      canSync: Boolean(walletAddress && sessionToken),
    }}>
      {children}
      {/* Toast Overlay */}
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 w-full max-w-xs">
        {toasts.map((t) => (
          <div key={t.id} className={`p-4 rounded-2xl shadow-lg text-white text-sm font-medium animate-bounce-in ${t.type === 'success' ? 'bg-green-600' : t.type === 'error' ? 'bg-red-600' : 'bg-blue-600'}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ContactContext.Provider>
  );
};

export const useContacts = () => useContext(ContactContext);
