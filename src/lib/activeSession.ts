/**
 * "Browser session" marker.
 *
 * The wallet connection and the sign-in must survive page refreshes, tab switches and new
 * tabs, but a NEW browser session (the browser was closed and reopened) must connect and
 * sign in again. A cookie with no expiry lives exactly that long, so it is the marker.
 * sessionStorage is a second marker for places where cookies are blocked (embedded previews).
 */

const COOKIE = 'settlex_active';
const FLAG = 'settlex_active_flag';

export function markActive(): void {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(FLAG, '1'); } catch { /* ignore */ }
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE}=1; path=/; SameSite=Lax${secure}`;
  } catch { /* ignore */ }
}

export function clearActive(): void {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(FLAG); } catch { /* ignore */ }
  try { document.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`; } catch { /* ignore */ }
}

export function isActive(): boolean {
  if (typeof window === 'undefined') return false;
  try { if (window.sessionStorage.getItem(FLAG) === '1') return true; } catch { /* ignore */ }
  try { return document.cookie.split('; ').some((c) => c === `${COOKIE}=1`); } catch { return false; }
}
