import { browserJar, cookieAttributes, type CookieJar, envName, readCookie } from 'lib/auth-cookie';

// `log out` is this device's (api.ts signOutDevice): the server ends every session of the device,
// but only when the call gets through. The mark is the device's own word for it: a base-domain
// cookie with a fresh random generation, written before anything is erased. Every address of the
// contour keeps the last generation it has seen (its own localStorage): on load and when the tab
// comes back, a generation it has not seen erases whatever log in it holds, and the call goes again
// with that address's own token. No clock is compared: a browser whose clock is behind or ahead of
// the server's ends the same log ins. A log in written here (writeAuthToken) records the generation
// it was written under, so a fresh log in after a log out stays.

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

const current = (jar: CookieJar): string => readCookie(jar, envName(MARK)) ?? '';

function freshGeneration(before: string): string {
  const bytes = new Uint8Array(16);
  for (;;) {
    crypto.getRandomValues(bytes);
    const g = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    if (g !== before) return g;
  }
}

/** This device logs out now: every address of the contour will see it. */
export function markDeviceSignedOut(
  jar: CookieJar = browserJar,
  store: Store = browserStore,
): void {
  const g = freshGeneration(current(jar));
  jar.write(`${envName(MARK)}=${g}; ${cookieAttributes(MARK_TTL_S)}`);
  store.set(g);
}

/** A log in is written here now: the generation it is written under counts as seen. */
export function markSeen(jar: CookieJar = browserJar, store: Store = browserStore): void {
  const g = current(jar);
  if (g) store.set(g);
}

/**
 * Whether this address must end the log in it holds: a log out of this device it has not seen yet.
 * The generation counts as seen either way.
 */
export function signedOutSince(
  token: string | null,
  jar: CookieJar = browserJar,
  store: Store = browserStore,
): boolean {
  const g = current(jar);
  if (!g || g === store.get()) return false;
  store.set(g);
  return !!token;
}
