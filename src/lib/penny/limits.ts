import { createHash } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase';

export const DAILY_LIMIT = Math.max(1, Number(process.env.PENNY_DAILY_LIMIT) || 20);

// Fallback when the usage table has not been created yet (per server instance only)
const memory = new Map<string, number>();

/** Count one message against a key (a wallet, or a hashed visitor key) and report if it is still allowed. */
async function hitKey(key: string, limit: number): Promise<{ allowed: boolean; used: number; limit: number }> {
  const day = new Date().toISOString().slice(0, 10);
  let used: number;
  const { data, error } = await supabaseAdmin.rpc('penny_hit', { p_wallet: key, p_day: day });
  if (error || typeof data !== 'number') {
    if (error) console.warn('[penny] usage table unavailable, using in-memory limit:', error.message);
    const k = `${key}:${day}`;
    used = (memory.get(k) ?? 0) + 1;
    memory.set(k, used);
    if (memory.size > 5000) memory.clear();
  } else {
    used = data;
  }
  return { allowed: used <= limit, used, limit };
}

/** Signed-in wallets: a daily message cap per wallet. */
export function hitDailyLimit(wallet: string) {
  return hitKey(wallet.toLowerCase(), DAILY_LIMIT);
}

/**
 * Landing-page visitors have no wallet, so they are limited per network address and in total.
 * The usage table only accepts address-shaped keys, so a visitor key is a hash formatted like one
 * (it can never match a real wallet).
 */
const VISITOR_LIMIT = Math.max(1, Number(process.env.PENNY_VISITOR_LIMIT) || 12);
const VISITOR_GLOBAL_LIMIT = Math.max(1, Number(process.env.PENNY_VISITOR_GLOBAL_LIMIT) || 300);
const hashKey = (label: string) => '0x' + createHash('sha256').update(`penny-visitor:${label}`).digest('hex').slice(0, 40);

export async function hitVisitorLimit(ip: string): Promise<{ allowed: boolean; reason?: 'visitor' | 'global' }> {
  const mine = await hitKey(hashKey(`ip:${ip}`), VISITOR_LIMIT);
  if (!mine.allowed) return { allowed: false, reason: 'visitor' };
  const all = await hitKey(hashKey('global'), VISITOR_GLOBAL_LIMIT);
  if (!all.allowed) return { allowed: false, reason: 'global' };
  return { allowed: true };
}
