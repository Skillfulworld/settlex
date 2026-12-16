import { MOCK_CONTACTS, ALL_TRANSACTIONS } from '@/lib/mockData';

const STORAGE_VERSION_KEY = 'contactsfi_storage_version';
const STORAGE_VERSION = 1;
const CONTACTS_KEY = 'contactsfi_contacts';
const TRANSACTIONS_KEY = 'contactsfi_transactions';

const isBrowser = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const writeJSON = (key: string, value: unknown) => {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`Failed to write ${key} to localStorage`, error);
  }
};

const readJSON = <T>(key: string, fallback: T): T => {
  if (!isBrowser()) return fallback;

  try {
    const storedValue = window.localStorage.getItem(key);
    if (storedValue === null) return fallback;

    const parsedValue = JSON.parse(storedValue) as T;
    return parsedValue;
  } catch (error) {
    console.warn(`Failed to parse ${key} from localStorage`, error);
    return fallback;
  }
};

const setStorageVersion = () => {
  if (!isBrowser()) return;

  try {
    window.localStorage.setItem(STORAGE_VERSION_KEY, String(STORAGE_VERSION));
  } catch (error) {
    console.warn('Failed to write storage version', error);
  }
};

const getStoredVersion = (): number => {
  if (!isBrowser()) return 0;

  try {
    const currentVersion = window.localStorage.getItem(STORAGE_VERSION_KEY);
    return currentVersion ? Number(currentVersion) : 0;
  } catch (error) {
    console.warn('Failed to read storage version', error);
    return 0;
  }
};

export const loadContacts = () => {
  if (!isBrowser()) return MOCK_CONTACTS;

  const storedContacts = readJSON<any[] | null>(CONTACTS_KEY, null);
  const hasStoredContacts = Array.isArray(storedContacts) && storedContacts.length > 0;
  if (hasStoredContacts) {
    if (getStoredVersion() !== STORAGE_VERSION) {
      setStorageVersion();
    }
    return storedContacts;
  }

  const seededContacts = MOCK_CONTACTS;
  saveContacts(seededContacts);
  return seededContacts;
};

export const saveContacts = (contacts: any[]) => {
  if (!isBrowser()) return;

  writeJSON(CONTACTS_KEY, contacts);
  setStorageVersion();
};

export const loadTransactions = () => {
  if (!isBrowser()) return ALL_TRANSACTIONS;

  const storedTransactions = readJSON<any[] | null>(TRANSACTIONS_KEY, null);
  const hasStoredTransactions = Array.isArray(storedTransactions) && storedTransactions.length > 0;
  if (hasStoredTransactions) {
    if (getStoredVersion() !== STORAGE_VERSION) {
      setStorageVersion();
    }
    return storedTransactions;
  }

  const seededTransactions = ALL_TRANSACTIONS;
  saveTransactions(seededTransactions);
  return seededTransactions;
};

export const saveTransactions = (transactions: any[]) => {
  if (!isBrowser()) return;

  writeJSON(TRANSACTIONS_KEY, transactions);
  setStorageVersion();
};

// ── Per-wallet contacts (local-first; synced to the server separately) ─────────
// Contacts used to live under one shared key for every wallet. They are now
// stored per wallet. The old key is never written again; it is only read once
// (as a backup source) so existing users keep their contacts.

const GUEST_KEY = 'settlex_contacts_guest';
const ADOPTED_KEY = 'settlex_contacts_adopted_by';

const walletKey = (prefix: string, wallet: string) => `${prefix}_${wallet.toLowerCase()}`;

// A demo contact the app used to seed. Treated as untouched only if id, name and wallet addresses all match.
const isUntouchedDemo = (c: any): boolean => {
  const demo = MOCK_CONTACTS.find((m: any) => m.id === c?.id && m.name === c?.name);
  if (!demo) return false;
  const a = (c.wallets || []).map((w: any) => String(w.address).toLowerCase()).sort().join(',');
  const b = (demo.wallets || []).map((w: any) => String(w.address).toLowerCase()).sort().join(',');
  return a === b;
};

export const loadGuestContacts = (): any[] => {
  if (!isBrowser()) return [];
  const own = readJSON<any[] | null>(GUEST_KEY, null);
  if (Array.isArray(own)) return own;
  const legacy = readJSON<any[] | null>(CONTACTS_KEY, null);
  const list = Array.isArray(legacy) ? legacy.filter(c => !isUntouchedDemo(c)) : [];
  writeJSON(GUEST_KEY, list);
  return list;
};

export const saveGuestContacts = (contacts: any[]) => writeJSON(GUEST_KEY, contacts);

export const loadWalletContacts = (wallet: string): any[] | null => {
  const v = readJSON<any[] | null>(walletKey('settlex_contacts', wallet), null);
  return Array.isArray(v) ? v : null;
};
export const saveWalletContacts = (wallet: string, contacts: any[]) => writeJSON(walletKey('settlex_contacts', wallet), contacts);

export const loadTombstones = (wallet: string): Record<string, number> =>
  readJSON<Record<string, number>>(walletKey('settlex_contacts_deleted', wallet), {});
export const saveTombstones = (wallet: string, t: Record<string, number>) => writeJSON(walletKey('settlex_contacts_deleted', wallet), t);

export const loadLastSynced = (wallet: string): number | null =>
  readJSON<number | null>(walletKey('settlex_contacts_synced', wallet), null);
export const saveLastSynced = (wallet: string, ts: number) => writeJSON(walletKey('settlex_contacts_synced', wallet), ts);

export const getAdoptedBy = (): string | null => (isBrowser() ? window.localStorage.getItem(ADOPTED_KEY) : null);
export const markAdopted = (wallet: string) => { if (isBrowser()) window.localStorage.setItem(ADOPTED_KEY, wallet.toLowerCase()); };

/** Drop repeated ids (keeps the last copy). Duplicate ids make lists render unpredictably. */
export const dedupeById = (list: any[]): any[] => {
  const seen = new Map<string, any>();
  for (const c of list) seen.set(String(c?.id), c);
  return list.filter(c => seen.get(String(c?.id)) === c);
};
