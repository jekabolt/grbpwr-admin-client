import { browserJar, cookieAttributes, type CookieJar, envName, readCookie } from 'lib/auth-cookie';

import { readAuthToken } from './auth-headers';

// `log out` is this device's (api.ts signOutDevice): the server ends every session of the device,
// but only when the call gets through. The mark is the device's own word for it: a base-domain
// cookie with the time of the last log out, written before anything is erased. Every address of
// the contour compares it with the last mark it has seen (its own localStorage) on load and when
// the tab comes back: a newer mark erases a log in issued before it, and the call goes again with
// that address's own token.

const MARK = 'lk_so';
const SEEN = 'authSignOutSeen';
const MARK_TTL_S = 30 * 24 * 3600;

interface Store {
  get(): string | null;
  set(v: string): void;
}

const browserStore: Store = {
  get: () => {
    try {
      return localStorage.getItem(SEEN);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      localStorage.setItem(SEEN, v);
    } catch {
      /* private window */
    }
  },
};

const num = (v: string | null): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The token's issue time in ms; 0 when it carries none. */
export function issuedAtMs(token: string | null): number {
  const part = token?.split('.')[1];
  if (!part) return 0;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const c = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))) as { iat?: unknown };
    return typeof c.iat === 'number' && Number.isFinite(c.iat) ? c.iat * 1000 : 0;
  } catch {
    return 0;
  }
}

/** This device logs out now: every address of the contour will see it. */
export function markDeviceSignedOut(
  nowMs = Date.now(),
  jar: CookieJar = browserJar,
  store: Store = browserStore,
): void {
  const at = String(Math.max(nowMs, num(readCookie(jar, envName(MARK))) + 1));
  jar.write(`${envName(MARK)}=${at}; ${cookieAttributes(MARK_TTL_S)}`);
  store.set(at);
}

/**
 * Whether this address's log in predates a log out it has not seen yet. The mark counts as seen
 * either way; a token without an issue time counts as older.
 */
export function signedOutSince(
  token: string | null,
  jar: CookieJar = browserJar,
  store: Store = browserStore,
): boolean {
  const mark = num(readCookie(jar, envName(MARK)));
  if (!mark || mark <= num(store.get())) return false;
  store.set(String(mark));
  if (!token) return false;
  const iat = issuedAtMs(token);
  return !iat || iat < mark;
}

/** The address's own token, when a newer log out of this device says it must go. */
export function tokenToEnd(): string | null {
  const token = readAuthToken();
  return signedOutSince(token) ? token : null;
}
