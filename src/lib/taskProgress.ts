/**
 * Browser-side helpers for daily tasks (the server and the points contract are the source of truth).
 */
export const ACTIVITY_EVENT = 'settlex:activity-recorded';   // detail: { kind, hash } once the server has verified a transaction
export const POINTS_CHANGED_EVENT = 'settlex:points-changed'; // a points total changed (check-in, claim). detail: { source }
export const CONTACT_SAVED_EVENT = 'settlex:contact-saved';  // a new contact with a wallet address was saved

export type TaskId = 'TASK_CONTACT' | 'TASK_SWAP' | 'TASK_SEND';

export interface TaskStatus {
  day: string;
  swaps: number;
  sends: number;
  claims: Record<TaskId, number>;
  limits: Record<TaskId, number>;
  ready: { TASK_SWAP: number; TASK_SEND: number };
}

export const utcDay = () => new Date().toISOString().slice(0, 10);
const contactKey = (wallet: string) => `settlex_contact_saved_${wallet.toLowerCase()}`;

export function getSessionToken(): string | null {
  try { return localStorage.getItem('settlex_session_token'); } catch { return null; }
}

/** Remember that this wallet saved a new contact today. Returns true if it's the first one today (UTC day). */
export function markContactSaved(wallet: string): boolean {
  try {
    if (localStorage.getItem(contactKey(wallet)) === utcDay()) return false;
    localStorage.setItem(contactKey(wallet), utcDay());
    return true;
  } catch { return false; }
}

export function contactSavedToday(wallet: string | null | undefined): boolean {
  if (!wallet) return false;
  try { return localStorage.getItem(contactKey(wallet)) === utcDay(); } catch { return false; }
}

/** Today's verified progress and on-chain claims. Returns null if it can't be read right now. */
export async function fetchTaskStatus(token: string | null, discover = false, doFetch: typeof fetch = fetch): Promise<TaskStatus | null> {
  if (!token) return null;
  try {
    const res = await doFetch(`/api/tasks/status${discover ? '?discover=1' : ''}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as TaskStatus;
  } catch { return null; }
}

/** Tell every screen that this wallet's points just changed, so they re-read the contract. */
export function announcePointsChanged(source = 'app'): void {
  try { window.dispatchEvent(new CustomEvent(POINTS_CHANGED_EVENT, { detail: { source } })); } catch { /* ignore */ }
}
