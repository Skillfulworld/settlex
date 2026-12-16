/**
 * GET /api/contacts  : the signed-in wallet's contacts (including delete markers)
 * PUT /api/contacts  : merge a batch of contacts from the browser (newest edit wins)
 *
 * Requires a session (Authorization: Bearer <token>). A wallet can only ever
 * read or write its own contacts; the wallet comes from the session, never from
 * the request body.
 */
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getSessionWallet } from '@/lib/session';

export const dynamic = 'force-dynamic';

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const MAX_PER_REQUEST = 500;
const MAX_PER_WALLET = 1000;
const MAX_WALLETS_PER_CONTACT = 20;

interface WalletEntry { id: string; provider: string; name: string; address: string; isDefault: boolean }
interface ClientContact {
  clientId: string;
  name: string;
  initials: string | null;
  color: string | null;
  notes: string | null;
  defaultProvider: string | null;
  wallets: WalletEntry[];
  updatedAt: number; // ms since epoch
  deleted: boolean;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

function cleanWallets(input: unknown): WalletEntry[] {
  if (!Array.isArray(input)) return [];
  const out: WalletEntry[] = [];
  for (const w of input.slice(0, MAX_WALLETS_PER_CONTACT)) {
    if (!w || typeof w !== 'object') continue;
    const o = w as Record<string, unknown>;
    const address = typeof o.address === 'string' ? o.address.trim() : '';
    if (!ADDRESS_RE.test(address)) continue; // only real EVM addresses are stored
    out.push({
      id: str(o.id, 64) ?? Math.random().toString(36).slice(2, 11),
      provider: str(o.provider, 40) ?? 'Other',
      name: str(o.name, 60) ?? 'Wallet',
      address: address.toLowerCase(),
      isDefault: o.isDefault === true,
    });
  }
  return out;
}

function cleanContact(input: unknown): ClientContact | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const clientId = str(o.clientId, 64);
  const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? Math.floor(o.updatedAt) : 0;
  if (!clientId || updatedAt <= 0) return null;
  const deleted = o.deleted === true;
  const name = str(o.name, 80) ?? (deleted ? 'deleted' : null);
  if (!name) return null;
  return {
    clientId,
    name,
    initials: deleted ? null : str(o.initials, 8),
    color: deleted ? null : str(o.color, 40),
    notes: deleted ? null : str(o.notes, 500),
    defaultProvider: deleted ? null : str(o.defaultProvider, 40),
    wallets: deleted ? [] : cleanWallets(o.wallets),
    updatedAt,
    deleted,
  };
}

type Row = {
  client_id: string; name: string; initials: string | null; color: string | null; notes: string | null;
  default_provider: string | null; wallets: WalletEntry[]; updated_at: string; deleted_at: string | null;
};

const toClient = (r: Row): ClientContact => ({
  clientId: r.client_id,
  name: r.name,
  initials: r.initials,
  color: r.color,
  notes: r.notes,
  defaultProvider: r.default_provider,
  wallets: Array.isArray(r.wallets) ? r.wallets : [],
  updatedAt: new Date(r.updated_at).getTime(),
  deleted: r.deleted_at !== null,
});

export async function GET(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabaseAdmin
    .from('user_contacts')
    .select('client_id,name,initials,color,notes,default_provider,wallets,updated_at,deleted_at')
    .eq('owner_wallet', wallet.toLowerCase())
    .order('updated_at', { ascending: true })
    .limit(MAX_PER_WALLET);

  if (error) {
    console.error('[contacts GET]', error.message);
    return NextResponse.json({ error: 'Could not load contacts' }, { status: 500 });
  }
  return NextResponse.json({ contacts: (data as Row[]).map(toClient) });
}

export async function PUT(req: NextRequest) {
  const wallet = await getSessionWallet(req);
  if (!wallet) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const owner = wallet.toLowerCase();

  let body: { contacts?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  if (!Array.isArray(body.contacts)) return NextResponse.json({ error: 'contacts must be an array' }, { status: 400 });
  if (body.contacts.length > MAX_PER_REQUEST) return NextResponse.json({ error: 'Too many contacts in one request' }, { status: 413 });

  const incoming = body.contacts.map(cleanContact).filter((c): c is ClientContact => c !== null);
  if (incoming.length === 0) return NextResponse.json({ applied: 0, skipped: 0 });

  // What the server already has for these contacts (to apply "newest edit wins")
  const ids = incoming.map(c => c.clientId);
  const { data: existing, error: exErr } = await supabaseAdmin
    .from('user_contacts')
    .select('client_id,updated_at')
    .eq('owner_wallet', owner)
    .in('client_id', ids);
  if (exErr) {
    console.error('[contacts PUT lookup]', exErr.message);
    return NextResponse.json({ error: 'Could not save contacts' }, { status: 500 });
  }
  const known = new Map<string, number>((existing ?? []).map(r => [r.client_id as string, new Date(r.updated_at as string).getTime()]));

  // Cap total stored contacts per wallet
  const newCount = incoming.filter(c => !known.has(c.clientId)).length;
  if (newCount > 0) {
    const { count } = await supabaseAdmin.from('user_contacts').select('id', { count: 'exact', head: true }).eq('owner_wallet', owner);
    if ((count ?? 0) + newCount > MAX_PER_WALLET) return NextResponse.json({ error: 'Contact limit reached' }, { status: 413 });
  }

  const toWrite = incoming.filter(c => c.updatedAt > (known.get(c.clientId) ?? 0));
  if (toWrite.length > 0) {
    const rows = toWrite.map(c => ({
      owner_wallet: owner,
      client_id: c.clientId,
      name: c.name,
      initials: c.initials,
      color: c.color,
      notes: c.notes,
      default_provider: c.defaultProvider,
      wallets: c.wallets,
      updated_at: new Date(c.updatedAt).toISOString(),
      deleted_at: c.deleted ? new Date(c.updatedAt).toISOString() : null,
    }));
    const { error } = await supabaseAdmin.from('user_contacts').upsert(rows, { onConflict: 'owner_wallet,client_id' });
    if (error) {
      console.error('[contacts PUT upsert]', error.message);
      return NextResponse.json({ error: 'Could not save contacts' }, { status: 500 });
    }
  }
  return NextResponse.json({ applied: toWrite.length, skipped: incoming.length - toWrite.length });
}
