"use client";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  loadTransactions, saveTransactions,
  loadGuestContacts, saveGuestContacts,
  loadWalletContacts, saveWalletContacts,
  loadTombstones, saveTombstones,
  loadLastSynced, saveLastSynced,
  getAdoptedBy, markAdopted,
} from '@/lib/storage';
import { mergeContacts, type RemoteContact } from '@/lib/contactsSync';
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
    if (!walletAddress) {
      list = loadGuestContacts();
      setLastSyncedAt(null);
    } else {
      const own = loadWalletContacts(bucket);
      if (own) {
        list = own;
      } else if (!getAdoptedBy()) {
        // First wallet on this browser adopts the contacts saved before per-wallet storage.
        const stamp = now();
        list = loadGuestContacts().map((c) => ({ ...c, updatedAt: c.updatedAt || stamp }));
        saveWalletContacts(bucket, list);
        markAdopted(bucket);
        saveGuestContacts([]);
      } else {
        list = [];
      }
      tombs = loadTombstones(bucket);
      setLastSyncedAt(loadLastSynced(bucket));
    }
    setContacts(list);
    setTombstones(tombs);
    setLoadedBucket(bucket);
    setSyncStatus('idle');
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
      const nextWallets = contact.wallets.filter((wallet: any) => wallet.id !== walletId);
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

  // ── Server sync ────────────────────────────────────────────────────────────
  const syncNow = useCallback(async (opts?: { manual?: boolean }): Promise<boolean> => {
    const myBucket = bucket;
    if (!walletAddress || !sessionToken || loadedBucket !== myBucket) return false;
    if (syncingRef.current) return false;
    syncingRef.current = true;
    setSyncStatus('syncing');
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

      const result = mergeContacts(contactsRef.current, tombsRef.current, remote);
      if (result.changedLocal) setContacts(result.contacts);
      setTombstones(result.tombstones);

      for (let i = 0; i < result.push.length; i += 200) {
        const put = await fetch('/api/contacts', {
          method: 'PUT',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ contacts: result.push.slice(i, i + 200) }),
        });
        if (!put.ok) throw new Error(`save failed (${put.status})`);
      }

      const ts = now();
      saveLastSynced(myBucket, ts);
      setLastSyncedAt(ts);
      setSyncStatus('synced');
      if (opts?.manual) addToast('Contacts updated');
      return true;
    } catch (err) {
      console.error('[contacts sync]', err);
      setSyncStatus('error');
      if (opts?.manual) addToast('Could not update contacts. Try again.', 'error');
      return false;
    } finally {
      syncingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, sessionToken, loadedBucket, bucket]);

  // Once per session (per wallet + session token) after sign-in
  useEffect(() => {
    if (!walletAddress || !sessionToken || loadedBucket !== bucket) return;
    const key = `${bucket}:${sessionToken}`;
    if (autoSyncedRef.current === key) return;
    autoSyncedRef.current = key;
    syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, sessionToken, loadedBucket]);

  // A few seconds after the user edits something
  useEffect(() => {
    if (changeTick === 0 || !walletAddress || !sessionToken) return;
    const timer = setTimeout(() => {
      if (syncingRef.current) { setChangeTick((t) => t + 1); return; }
      syncNow();
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeTick]);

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
      lastSyncedAt,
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
