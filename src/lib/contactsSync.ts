/**
 * Pure merge logic for contacts sync. No network or storage here.
 * Rule: for every contact, the newest edit (or delete) wins.
 */

export interface RemoteContact {
  clientId: string;
  name: string;
  initials: string | null;
  color: string | null;
  notes: string | null;
  defaultProvider: string | null;
  wallets: any[];
  updatedAt: number;
  deleted: boolean;
}

export interface MergeResult {
  contacts: any[];                      // new local list
  tombstones: Record<string, number>;   // new local delete markers
  push: any[];                          // payload for PUT /api/contacts
  changedLocal: boolean;                // true if the local list changed
}

const toLocal = (r: RemoteContact, existing?: any) => ({
  ...(existing ?? {}),
  id: r.clientId,
  name: r.name,
  initials: r.initials ?? (r.name || '?').split(' ').map(n => n[0]).join('').toUpperCase(),
  ...(r.color ? { color: r.color } : {}),
  notes: r.notes ?? '',
  defaultProvider: r.defaultProvider ?? existing?.defaultProvider,
  wallets: r.wallets,
  updatedAt: r.updatedAt,
  health: existing?.health ?? ['Fresh Wallet'],
  transactions: existing?.transactions ?? [],
});

const toPush = (c: any, deleted: boolean, updatedAt: number) => ({
  clientId: String(c.id),
  name: c.name ?? 'deleted',
  initials: c.initials ?? null,
  color: typeof c.color === 'string' ? c.color : null,
  notes: c.notes ?? null,
  defaultProvider: c.defaultProvider ?? null,
  wallets: c.wallets ?? [],
  updatedAt,
  deleted,
});

export function mergeContacts(
  local: any[],
  tombstones: Record<string, number>,
  remote: RemoteContact[],
  now: number = Date.now(),
): MergeResult {
  const remoteById = new Map(remote.map(r => [r.clientId, r]));
  const localById = new Map(local.map(c => [String(c.id), c]));
  const ids = new Set<string>([...remoteById.keys(), ...localById.keys(), ...Object.keys(tombstones)]);

  const contacts: any[] = [];
  const nextTombs: Record<string, number> = {};
  const push: any[] = [];
  let changedLocal = false;

  for (const id of ids) {
    const l = localById.get(id);
    const r = remoteById.get(id);
    const tomb = tombstones[id];

    // Local state: deleted (tombstone at least as new as the contact) or alive
    const localDeleted = tomb !== undefined && (!l || tomb >= (l.updatedAt ?? 0));
    const localTs = localDeleted ? tomb : (l ? (l.updatedAt || 0) : 0);

    if (!r) {
      // Only exists locally
      if (localDeleted) continue; // nothing on the server to delete
      if (l) {
        const ts = l.updatedAt || now;
        contacts.push(ts === l.updatedAt ? l : { ...l, updatedAt: ts });
        if (ts !== l.updatedAt) changedLocal = true;
        push.push(toPush(l, false, ts));
      }
      continue;
    }

    // Exists on the server
    if (localTs > r.updatedAt) {
      // Local is newer: keep it and push it
      if (localDeleted) { nextTombs[id] = localTs; push.push(toPush(l ?? { id }, true, localTs)); }
      else if (l) { contacts.push(l); push.push(toPush(l, false, localTs)); }
      continue;
    }

    // Server is newer or equal: take the server's version
    if (r.deleted) {
      if (l) changedLocal = true; // removing it locally
      continue;
    }
    const merged = toLocal(r, l);
    contacts.push(merged);
    if (!l || JSON.stringify(stable(l)) !== JSON.stringify(stable(merged))) changedLocal = true;
  }

  return { contacts: orderLike(local, contacts), tombstones: nextTombs, push, changedLocal };
}

// Keep the user's existing order; new contacts go at the end.
function orderLike(before: any[], after: any[]): any[] {
  const pos = new Map(before.map((c, i) => [String(c.id), i]));
  return [...after].sort((a, b) => (pos.get(String(a.id)) ?? 1e9) - (pos.get(String(b.id)) ?? 1e9));
}

function stable(c: any) {
  return { id: c.id, name: c.name, notes: c.notes ?? '', dp: c.defaultProvider, w: c.wallets, u: c.updatedAt };
}
