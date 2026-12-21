/**
 * Sign-In with Ethereum (EIP-4361) message: build it in the browser, check it on the server.
 *
 * Why this matters: wallets such as MetaMask compare the site named in the message ("domain" and "URI")
 * with the site that is actually asking for the signature. If they differ, the wallet shows a
 * "Suspicious sign-in request" warning. So the message must always name the site the user is on.
 * The server performs the same comparison so a signature made for another site cannot be used here.
 */
import { getAddress } from 'viem';

export const SIGN_IN_STATEMENT = 'Sign in to Settle Exchange';
const SESSION_DAYS = 7;
const MAX_ISSUED_AGE_MS = 10 * 60 * 1000;   // a sign-in request is only valid for 10 minutes
const MAX_CLOCK_SKEW_MS = 2 * 60 * 1000;

export interface SignInFields {
  domain: string;      // host the user is on, e.g. www.settlex.click
  uri: string;         // origin the user is on, e.g. https://www.settlex.click
  address: string;     // wallet address (any case; written in EIP-55 checksum form)
  chainId: number;     // the network the wallet is currently on
  nonce: string;
  issuedAt: Date;
  expiresAt?: Date;
}

/** The exact text the wallet shows and the user signs. */
export function buildSignInMessage(f: SignInFields): string {
  const expiresAt = f.expiresAt ?? new Date(f.issuedAt.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  return [
    `${f.domain} wants you to sign in with your Ethereum account:`,
    getAddress(f.address),           // EIP-55 checksum casing is required by the standard (and by MetaMask)
    '',
    SIGN_IN_STATEMENT,
    '',
    `URI: ${f.uri}`,
    'Version: 1',
    `Chain ID: ${f.chainId}`,
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt.toISOString()}`,
    `Expiration Time: ${expiresAt.toISOString()}`,
  ].join('\n');
}

export interface ParsedSignIn {
  domain: string; address: string; statement: string; uri: string; version: string;
  chainId: number; nonce: string; issuedAt: Date; expirationTime: Date | null;
}

export function parseSignInMessage(message: string): ParsedSignIn | null {
  const lines = message.split('\n');
  const m = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0] ?? '');
  if (!m) return null;
  const address = (lines[1] ?? '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return null;
  const field = (name: string) => {
    const line = lines.find((l) => l.startsWith(`${name}: `));
    return line ? line.slice(name.length + 2).trim() : null;
  };
  const uri = field('URI'), version = field('Version'), chain = field('Chain ID'), nonce = field('Nonce'), issued = field('Issued At'), exp = field('Expiration Time');
  if (!uri || !version || !chain || !nonce || !issued) return null;
  const issuedAt = new Date(issued);
  if (Number.isNaN(issuedAt.getTime())) return null;
  const expirationTime = exp ? new Date(exp) : null;
  if (expirationTime && Number.isNaN(expirationTime.getTime())) return null;
  return {
    domain: m[1].toLowerCase(), address, statement: (lines[3] ?? '').trim(), uri, version,
    chainId: Number(chain), nonce, issuedAt, expirationTime,
  };
}

export type SignInCheck =
  | { ok: true; parsed: ParsedSignIn }
  | { ok: false; code: 'format' | 'domain' | 'stale' | 'expired'; error: string };

const WRONG_SITE = 'This sign-in request was made for a different site. Please refresh the page and try again.';

/**
 * Accept a message only if it names one of the hosts this server is really serving, is in the expected
 * format and is recent. `hosts` must come from the server itself (never from data a caller can choose).
 */
export function validateSignInMessage(message: string, hosts: string[], now: Date = new Date()): SignInCheck {
  const p = parseSignInMessage(message);
  if (!p || p.version !== '1' || !/^[a-zA-Z0-9]{8,}$/.test(p.nonce) || !Number.isInteger(p.chainId) || p.chainId <= 0) {
    return { ok: false, code: 'format', error: 'The sign-in message is not valid. Please refresh the page and try again.' };
  }
  const allowed = hosts.map((h) => h.toLowerCase());
  let uriHost = '';
  let uriProtocol = '';
  try { const u = new URL(p.uri); uriHost = u.host.toLowerCase(); uriProtocol = u.protocol; } catch { /* handled below */ }
  if (!allowed.includes(p.domain) || uriHost !== p.domain || !['https:', 'http:'].includes(uriProtocol)) {
    return { ok: false, code: 'domain', error: WRONG_SITE };
  }
  const age = now.getTime() - p.issuedAt.getTime();
  if (age > MAX_ISSUED_AGE_MS || age < -MAX_CLOCK_SKEW_MS) {
    return { ok: false, code: 'stale', error: 'This sign-in request has expired. Please try again.' };
  }
  if (p.expirationTime && p.expirationTime.getTime() <= now.getTime()) {
    return { ok: false, code: 'expired', error: 'This sign-in request has expired. Please try again.' };
  }
  return { ok: true, parsed: p };
}

/** Hosts this server answers for. Only the server's own Host header counts (plus an explicit allow-list). */
export function allowedSignInHosts(headers: { get(name: string): string | null }, nodeEnv = process.env.NODE_ENV): string[] {
  const hosts = new Set<string>();
  const add = (v: string | null | undefined) => { if (v) hosts.add(v.split(',')[0].trim().toLowerCase()); };
  add(headers.get('host'));
  for (const h of (process.env.SIWE_ALLOWED_HOSTS ?? '').split(',')) add(h);
  if (nodeEnv !== 'production') {
    // Development and preview sandboxes sit behind proxies that rewrite Host; trust what the browser says there only.
    add(headers.get('x-forwarded-host'));
    try { add(new URL(headers.get('origin') ?? '').host); } catch { /* no origin */ }
  }
  hosts.delete('');
  return [...hosts];
}
