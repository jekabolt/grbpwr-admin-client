import { currentHost } from 'lib/host';

import { stillUnder } from './signout-mark';

export { deviceGeneration } from './signout-mark';

// The one place that reads the session token and builds the headers every backend call carries.
// The token lives in this origin's localStorage: each team host keeps its own session.

const KEY = 'authToken';

export function readAuthToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// Only an interactive sign-in in this tab can rebind a live page. A swap writes for
// the next page. Workers have no page or localStorage of their own.
let pageToken = typeof window === 'undefined' ? undefined : readAuthToken();

export function pageAuthToken(): string | null {
  return pageToken === undefined ? readAuthToken() : pageToken;
}

/** Only for the reload limit, when this page has to keep running. */
export function adoptStoredToken(): void {
  const before = pageAuthToken();
  pageToken = readAuthToken();
  sessionChanged(before, pageToken);
}

// Called when a stored session is replaced or removed: data read under it must not show under the
// next one (it may be another account). `index.tsx` clears the query cache here.
const replaced = new Set<() => void>();

export function onSessionReplaced(fn: () => void): () => void {
  replaced.add(fn);
  return () => {
    replaced.delete(fn);
  };
}

export function sessionChanged(before: string | null, after: string | null): void {
  if (before && before !== after) replaced.forEach((fn) => fn());
}

// api.ts: a log in refused because the device logged out while it was on its way is ended there
let refused: (token: string) => void = () => undefined;

export function onRefusedSignIn(fn: (token: string) => void): void {
  refused = fn;
}

/**
 * Stores a log in, bound to `startedUnder`, the device's log-out generation read before its request
 * started (deviceGeneration): a log out of this device since then wins — nothing is written, the
 * server is told to end it, and the answer is false. A swap also requires its old token
 * to still be current. Leave the page binding and cache alone until session.ts leaves.
 */
export function writeAuthToken(token: string, startedUnder: string, swapFrom?: string): boolean {
  if (!stillUnder(startedUnder)) {
    if (token) refused(token);
    return false;
  }
  const before = readAuthToken();
  if (swapFrom !== undefined && before !== swapFrom) return false;
  try {
    localStorage.setItem(KEY, token);
  } catch {
    /* private window: the session lasts this tab only */
  }
  if (swapFrom === undefined) {
    pageToken = token;
    sessionChanged(before, token);
  }
  return true;
}

export function clearAuthToken(swapFrom?: string): void {
  const before = readAuthToken();
  // A late refusal on this page cannot erase another tab's sign-in.
  if (!before || before !== (swapFrom ?? pageAuthToken())) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  if (swapFrom === undefined) sessionChanged(before, null);
}

/** `Bearer <token>`, or '' when signed out. */
export function bearer(token = readAuthToken()): string {
  return token ? `Bearer ${token}` : '';
}

/**
 * The team this tab talks to. A team host names it; a legacy host sends `VITE_DEFAULT_TEAM` only when
 * the build sets it, so a build without it (admin.beta.grbpwr.com today) sends exactly the headers
 * it always did.
 */
export function teamHeader(): string {
  const h = currentHost();
  return h.kind === 'team' || h.kind === 'legacy' ? h.slug : '';
}

export function authHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  const auth = bearer(token);
  if (auth) headers['Grpc-Metadata-Authorization'] = auth;
  const team = teamHeader();
  if (team) headers['Grpc-Metadata-X-Team'] = team;
  return headers;
}

/** Just the team header, for the few callers that build their own auth line. */
export function teamHeaders(): Record<string, string> {
  const team = teamHeader();
  return team ? { 'Grpc-Metadata-X-Team': team } : {};
}
