/**
 * Pure decision logic for syncing the user's profile (username + picture).
 * The profile lives in the browser first; the server copy lets other devices see it.
 *
 *  - If this device has unsaved changes ("dirty"): push them.
 *  - Else if the server has no profile yet but this device does: push (first upload).
 *  - Else if the server copy changed since we last saw it: pull it.
 *  - Otherwise nothing to do.
 */

export interface LocalProfile {
  username: string;
  avatar: string | null;
  dirty?: boolean;
  serverUpdatedAt?: string | null;
}

export interface ServerProfile {
  username: string | null;
  avatar_url: string | null;
  updated_at?: string | null;
}

export type ProfileAction = 'push' | 'pull' | 'none';

export function decideProfileSync(local: LocalProfile, server: ServerProfile): ProfileAction {
  const localHasData = Boolean(local.username?.trim() || local.avatar);
  const serverHasData = Boolean(server.username || server.avatar_url);

  if (local.dirty) return localHasData ? 'push' : 'none';
  if (!serverHasData) return localHasData ? 'push' : 'none';

  const changedOnServer = (server.updated_at ?? null) !== (local.serverUpdatedAt ?? null);
  const differs = (server.username ?? '') !== (local.username ?? '') || (server.avatar_url ?? null) !== (local.avatar ?? null);
  return changedOnServer || differs ? 'pull' : 'none';
}

/** The fields to send to the server (only what is set and valid for the server). */
export function profilePatchBody(local: LocalProfile): { username?: string; avatar_url?: string } {
  const body: { username?: string; avatar_url?: string } = {};
  const u = (local.username ?? '').replace(/^@/, '').trim();
  if (u.length >= 2) body.username = u;
  if (local.avatar) body.avatar_url = local.avatar;
  return body;
}

export const PROFILE_KEY = 'settlex_profile';

export function readLocalProfile(wallet: string): LocalProfile {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`${PROFILE_KEY}_${wallet.toLowerCase()}`) : null;
    if (raw) {
      const p = JSON.parse(raw);
      return { username: p.username ?? '', avatar: p.avatar ?? null, dirty: !!p.dirty, serverUpdatedAt: p.serverUpdatedAt ?? null };
    }
  } catch { /* ignore */ }
  return { username: '', avatar: null, dirty: false, serverUpdatedAt: null };
}

export function writeLocalProfile(wallet: string, p: LocalProfile) {
  try { window.localStorage.setItem(`${PROFILE_KEY}_${wallet.toLowerCase()}`, JSON.stringify(p)); } catch { /* ignore */ }
}

export const PROFILE_CHANGED_EVENT = 'settlex:profile-changed';   // this device edited the profile
export const PROFILE_UPDATED_EVENT = 'settlex:profile-updated';   // a newer profile was pulled from the server
