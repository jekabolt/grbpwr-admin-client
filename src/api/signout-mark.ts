import { browserJar, cookieAttributes, type CookieJar, envName, readCookie } from 'lib/auth-cookie';

// `log out` is this device's (api.ts signOutDevice): the server ends every session of the device,
// but only when the call gets through. The mark is the device's own word for it: a base-domain
// cookie with a fresh random generation, written before anything is erased. Every address of the
// contour keeps the last generation it has seen (its own localStorage): on load and when the tab
// comes back, a generation it has not seen erases whatever log in it holds, and the call goes again
// with that address's own token. No clock is compared: a browser whose clock is behind or ahead of
// the server's ends the same log ins. A log in is bound to the generation read before its request
// started (deviceGeneration): written only if the device has not logged out since (stillUnder), else
// it goes (writeAuthToken) — a log out on another address while a log in is on its way wins.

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

let drawn = 0;

/** 16 random bytes; a generation needs only to be new, not secret, so a browser without crypto still has one. */
function randomBytes(): Uint8Array {
  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    const n = ++drawn;
    for (let i = 0; i < 4; i++) bytes[12 + i] ^= (n >>> (8 * i)) & 0xff;
  }
  return bytes;
}

function freshGeneration(before: string): string {
  for (;;) {
    const g = Array.from(randomBytes(), (b) => b.toString(16).padStart(2, '0')).join('');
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

/** The device's log-out generation now: read before a sign-in request starts, kept with its answer. */
export function deviceGeneration(jar: CookieJar = browserJar): string {
  return current(jar);
}

/**
 * Whether a log in started under `startedUnder` may be written: no log out of this device since.
 * Yes: the generation counts as seen. No: it stays unseen, so the log in this address may still
 * hold goes too (signedOutSince).
 */
export function stillUnder(
  startedUnder: string,
  jar: CookieJar = browserJar,
  store: Store = browserStore,
): boolean {
  const g = current(jar);
  if (g !== startedUnder) return false;
  if (g) store.set(g);
  return true;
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
