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

// Called when a stored session is replaced or removed: data read under it must not show under the
// next one (it may be another account). `index.tsx` clears the query cache here.
const replaced = new Set<() => void>();
// Called when the same person in the same team gets a new token (a change of rights swapped it,
// here or in another tab): the data stays theirs, so the cache is re-read in place, not cleared —
// clearing it under a mounted page strands every screen on queries nobody fetches again.
const renewed = new Set<(token: string) => void>();

export function onSessionReplaced(fn: () => void): () => void {
  replaced.add(fn);
  return () => {
    replaced.delete(fn);
  };
}

/** `fn` gets the new token. */
export function onSessionRenewed(fn: (token: string) => void): () => void {
  renewed.add(fn);
  return () => {
    renewed.delete(fn);
  };
}

/** `uid:tid` of a team token; '' for any other token (legacy, unreadable). */
function holder(token: string): string {
  try {
    const part = token.split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const { uid, tid } = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    return typeof uid === 'number' && uid > 0 && typeof tid === 'number' && tid > 0
      ? `${uid}:${tid}`
      : '';
  } catch {
    return '';
  }
}

export function sessionChanged(before: string | null, after: string | null): void {
  if (!before || before === after) return;
  if (after && holder(before) !== '' && holder(before) === holder(after)) {
    renewed.forEach((fn) => fn(after));
  } else {
    replaced.forEach((fn) => fn());
  }
}

// api.ts: a log in refused because the device logged out while it was on its way is ended there
let refused: (token: string) => void = () => undefined;

export function onRefusedSignIn(fn: (token: string) => void): void {
  refused = fn;
}

/**
 * Stores a log in, bound to `startedUnder`, the device's log-out generation read before its request
 * started (deviceGeneration): a log out of this device since then wins — nothing is written, the
 * server is told to end it, and the answer is false.
 */
export function writeAuthToken(token: string, startedUnder: string): boolean {
  if (!stillUnder(startedUnder)) {
    if (token) refused(token);
    return false;
  }
  const before = readAuthToken();
  try {
    localStorage.setItem(KEY, token);
  } catch {
    /* private window: the session lasts this tab only */
  }
  sessionChanged(before, token);
  return true;
}

export function clearAuthToken(): void {
  const before = readAuthToken();
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  sessionChanged(before, null);
}

/** `Bearer <token>`, or '' when signed out. */
export function bearer(): string {
  const token = readAuthToken();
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

export function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const auth = bearer();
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
