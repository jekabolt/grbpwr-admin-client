import type { QueryClient, QueryKey } from '@tanstack/react-query';

import {
  bearer,
  clearAuthToken,
  deviceGeneration,
  onSessionRenewed,
  onSessionReplaced,
  sessionChanged,
  writeAuthToken,
} from './auth-headers';

// The session's pulse. The guard (`ProtectedRoute`) reads the stored token while it renders; this
// module tells it WHEN to render again: a backend refused the token (401), the token reached its
// `exp`, the tab came back to the front, or another tab of this origin signed in or out. Without it
// a session that died under an open page left the page up, with every call failing.

const KEY = 'authToken';

type Listener = () => void;
const listeners = new Set<Listener>();
let pulse = 0;

export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function sessionPulse(): number {
  return pulse;
}

/** Makes every guard look at the stored token again. */
export function checkSession(): void {
  pulse += 1;
  listeners.forEach((l) => l());
}

// api.ts: swaps a token a change of rights ended (RefreshTeamSession) — the new token, or null when
// the server refuses; throws `{ status: 503 }` while the rights are being written.
type Refresher = (sentBearer: string) => Promise<string | null>;
let refresher: Refresher | null = null;

export function onRefreshSession(fn: Refresher): void {
  refresher = fn;
}

const SETTLE_MS = 1500;
let inFlight: { bearer: string; done: Promise<void> } | null = null;

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function swap(sentBearer: string): Promise<string | null> {
  if (!refresher) return null;
  for (let attempt = 0; ; attempt++) {
    try {
      return await refresher(sentBearer);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status !== 503 || attempt > 0) return null;
      await sleep(SETTLE_MS);
    }
  }
}

/**
 * A backend answered `status` to a request that carried `sentBearer` (`Bearer <token>`, or '').
 * A 401 to a signed request ends the session — unless the stored token has changed since the
 * request left: a late 401 from before a fresh sign-in must not end the new session. A token a
 * change of rights ended is first swapped once for one with the current rights: the stored token is
 * replaced (the query cache is re-read in place, the account first: settleQueries) and the guards
 * look again. Every other ending still clears the session.
 */
export function noteAuthStatus(status: number, sentBearer: string): void {
  if (status !== 401 || !sentBearer) return;
  if (bearer() !== sentBearer) return;
  if (inFlight?.bearer === sentBearer) return;
  const startedUnder = deviceGeneration();
  const done = swap(sentBearer).then((token) => {
    inFlight = null;
    if (bearer() !== sentBearer) return; // signed in or out meanwhile: that wins
    if (!token || !writeAuthToken(token, startedUnder)) clearAuthToken();
    checkSession();
  });
  inFlight = { bearer: sentBearer, done };
}

/** The swap under way, for tests. */
export function refreshInFlight(): Promise<void> | undefined {
  return inFlight?.done;
}

/**
 * The same person got a new token: nothing they read is foreign, so the cache stays and every
 * mounted screen keeps its query. Fetches still out with the ended token are dropped (their screen
 * goes back to the state before them, never a silent `loading…`), the account is read first — the
 * menu, the guards and the workspace gate read their rights from it — then every active query
 * again, all with the new token.
 */
export async function settleQueries(client: QueryClient, account: QueryKey): Promise<void> {
  await client.cancelQueries();
  const first = new Set(client.getQueryCache().findAll({ queryKey: account }));
  await client.invalidateQueries({ queryKey: account });
  await client.invalidateQueries({ predicate: (q) => !first.has(q) });
}

/**
 * index.tsx: another account or a sign-out clears the cache (data read under one session must not
 * show under the next); a renewed token of the same person re-reads it in place.
 */
export function bindQueryCache(client: QueryClient, account: QueryKey): () => void {
  const offReplaced = onSessionReplaced(() => client.clear());
  const offRenewed = onSessionRenewed(() => void settleQueries(client, account));
  return () => {
    offReplaced();
    offRenewed();
  };
}

if (typeof window !== 'undefined') {
  // another tab of this origin signed in or out (the event never fires in the tab that wrote)
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    if (e.key === KEY) sessionChanged(e.oldValue, e.newValue);
    checkSession();
  });
  // a background tab's timers are throttled: look again when the person comes back
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkSession();
  });
  window.addEventListener('focus', checkSession);
}
