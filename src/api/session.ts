import type { Mutation, Query, QueryClient, QueryKey } from '@tanstack/react-query';

import {
  bearer,
  clearAuthToken,
  deviceGeneration,
  onSessionRenewed,
  onSessionReplaced,
  readAuthToken,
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
// the server refuses; throws `{ status: 503 }` while the rights are being written. `signal` ends a
// request past its deadline.
type Refresher = (sentBearer: string, signal: AbortSignal) => Promise<string | null>;
let refresher: Refresher | null = null;

export function onRefreshSession(fn: Refresher): void {
  refresher = fn;
}

/**
 * settleMs: the pause before one more swap while the rights are being written (503).
 * swapMs: a swap gets this long; past it one more try, then the session ends — never a swap without end.
 * unproven: swaps in a row whose token never got one answer; past this the session ends, not a loop.
 * accountPauses: before the account is read again after a failed try; past the last the session ends.
 * accountMs: an account read gets this long, then it counts as failed.
 * writesMs: how long the writes on their way at a swap are waited for, to read the screens once more.
 * Tests shorten them.
 */
export const timing = {
  settleMs: 1500,
  swapMs: 10_000,
  unproven: 3,
  accountPauses: [1000, 2000, 4000],
  accountMs: 10_000,
  writesMs: 30_000,
};
let inFlight: { bearer: string; done: Promise<void> } | null = null;
let unproven = 0;

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const TIMEOUT = { status: 'timeout' };

async function ask(fn: Refresher, sentBearer: string): Promise<string | null> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, fail) => {
    timer = setTimeout(() => {
      fail(TIMEOUT);
      ctl.abort();
    }, timing.swapMs);
  });
  try {
    return await Promise.race([fn(sentBearer, ctl.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function swap(sentBearer: string): Promise<string | null> {
  if (!refresher) return null;
  for (let attempt = 0; ; attempt++) {
    try {
      return await ask(refresher, sentBearer);
    } catch (e) {
      const status = (e as { status?: unknown })?.status;
      if ((status !== 503 && e !== TIMEOUT) || attempt > 0) return null;
      await sleep(timing.settleMs);
    }
  }
}

// One swap at a time across this origin's tabs: two tabs refused together must not both trade the
// same ended token — the server refuses the second trade, and that refusal would sign every tab out.
const LOCK = 'authSwap';
const LEASE = 'authSwapLease';

type Lease = { by: string; until: number };

function readLease(): Lease | null {
  try {
    const v = JSON.parse(localStorage.getItem(LEASE) ?? 'null') as Lease | null;
    return v && typeof v.by === 'string' && typeof v.until === 'number' ? v : null;
  } catch {
    return null;
  }
}

function writeLease(by: string): void {
  try {
    const until = Date.now() + 2 * timing.swapMs + timing.settleMs;
    localStorage.setItem(LEASE, JSON.stringify({ by, until }));
  } catch {
    /* no storage: the tab goes alone */
  }
}

async function exclusive(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks?.request) return locks.request(LOCK, fn);
  // no Web Locks: a lease in this origin's storage, taken in turn; it runs out on its own
  const me = `${Date.now()}:${Math.random()}`;
  for (;;) {
    const held = readLease();
    if (!held || held.until < Date.now()) {
      writeLease(me);
      await sleep(0); // a tab writing at the same moment overwrites it here
      const now = readLease();
      if (!now || now.by === me) break; // ours, or storage keeps no lease: go alone
    }
    await sleep(50);
  }
  try {
    await fn();
  } finally {
    try {
      if (readLease()?.by === me) localStorage.removeItem(LEASE);
    } catch {
      /* nothing stored */
    }
  }
}

/**
 * A backend answered `status` to a request that carried `sentBearer` (`Bearer <token>`, or '').
 * A 401 to a signed request ends the session — unless the stored token has changed since the
 * request left: a late 401 from before a fresh sign-in must not end the new session. A token a
 * change of rights ended is first swapped once for one with the current rights, under the lock of
 * every tab: a tab that finds the token already swapped by another sends nothing (its screens are
 * read again with the new one: the storage event settles them). Only the stored token that was
 * refused is ever cleared. Every other ending still clears the session.
 */
export function noteAuthStatus(status: number, sentBearer: string): void {
  if (!sentBearer || bearer() !== sentBearer) return;
  if (status >= 200 && status < 300) {
    unproven = 0;
    return;
  }
  if (status !== 401) return;
  if (inFlight?.bearer === sentBearer) return;
  const startedUnder = deviceGeneration();
  const done = exclusive(async () => {
    if (bearer() !== sentBearer) return; // swapped by another tab, or signed in or out: that wins
    const token = unproven < timing.unproven ? await swap(sentBearer) : null;
    if (bearer() !== sentBearer) return;
    if (token && writeAuthToken(token, startedUnder)) unproven += 1;
    else clearAuthToken();
  })
    .catch(() => undefined)
    .then(() => {
      inFlight = null;
      checkSession();
    });
  inFlight = { bearer: sentBearer, done };
}

/** The swap under way, for tests. */
export function refreshInFlight(): Promise<void> | undefined {
  return inFlight?.done;
}

/**
 * The same person got `token`. Fetches still out with the ended token are dropped (their screen goes
 * back to the state before them, never a silent `loading…`) and answers no screen holds go. The
 * account is read first — the menu, the guards and the workspace gate read the rights from it —
 * with a deadline, again after a pause when it fails; then every other answer is emptied, its
 * screen told, and the active ones read again with the new token. A failed or late account read
 * empties every answer at once, the account too: nothing of the old rights stays on a screen while
 * it is tried again. A 401 to the account is the session's to answer; an account that cannot be
 * read ends the session — only while the stored token is still `token` (another tab may have
 * stored a newer one already: its own pass follows). A write that was on its way can put back an old
 * answer or roll back to one. Read the screens again after those writes, and after each one that
 * outlasts the wait. `stale` says a newer change took over: this pass stops at its next step.
 */
export async function settleQueries(
  client: QueryClient,
  account: QueryKey,
  token: string,
  stale: () => boolean = () => false,
): Promise<void> {
  const cache = client.getQueryCache();
  const others = () => {
    const own = new Set(cache.findAll({ queryKey: account }));
    return (q: Query) => !own.has(q);
  };
  const writes = client
    .getMutationCache()
    .getAll()
    .filter((m) => m.state.status === 'pending');
  await client.cancelQueries();
  if (stale()) return;
  const old = others();
  client.removeQueries({ predicate: (q) => old(q) && q.getObserversCount() === 0 });
  for (let i = 0; ; i++) {
    try {
      await within(client.refetchQueries({ queryKey: account }, { throwOnError: true }));
      break;
    } catch (e) {
      if (stale()) return;
      if (e === TIMEOUT) await client.cancelQueries({ queryKey: account });
      if (i === 0) cache.getAll().forEach((q) => q.reset());
      if ((e as { status?: number })?.status === 401) return;
      if (i >= timing.accountPauses.length) {
        await exclusive(async () => {
          if (stale() || readAuthToken() !== token) return;
          clearAuthToken();
          checkSession();
        });
        return;
      }
      await sleep(timing.accountPauses[i]);
      if (stale()) return;
    }
  }
  if (stale()) return;
  const reset = () => client.resetQueries({ predicate: others() });
  await reset();
  if (!writes.length || stale()) return;
  const afterWrite = async () => {
    await sleep(0); // after the write's own callbacks
    if (!stale()) await reset();
  };
  if (await answered(client, writes, afterWrite)) await afterWrite();
}

/** `work`, or TIMEOUT past `timing.accountMs`. */
async function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(TIMEOUT), timing.accountMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Batch answers through the deadline, including any that landed during the first reset. */
function answered(client: QueryClient, writes: Mutation[], onLate: () => void): Promise<boolean> {
  const pending = new Set(writes.filter((m) => m.state.status === 'pending'));
  if (!pending.size) return Promise.resolve(true);
  return new Promise((done) => {
    let late = false;
    const stop = () => {
      clearTimeout(timer);
      off();
      offReplaced();
      offRenewed();
    };
    const cancel = () => {
      stop();
      done(false);
    };
    const offReplaced = onSessionReplaced(cancel);
    const offRenewed = onSessionRenewed(cancel);
    const timer = setTimeout(() => {
      late = true;
      done(pending.size < writes.length);
    }, timing.writesMs);
    const off = client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.mutation.state.status === 'pending') return;
      if (!pending.delete(event.mutation)) return;
      if (!pending.size) stop();
      if (late) onLate();
      else if (!pending.size) done(true);
    });
  });
}

export type SessionCache = { client: QueryClient; n: number };

/**
 * index.tsx: the query cache of the signed-in person. Another account or a sign-out gets a NEW, empty
 * client and a new `n` the tree remounts on: nothing read, mounted or still on its way under the last
 * person (a late mutation callback included) can show under the next, and a write of the last person
 * waiting for its next try never runs (it would carry the next person's token). A renewed token of
 * the same person settles the cache in place, one pass at a time: a newer change stops the older
 * pass; a hidden tab settles when it is shown again.
 */
export function createSessionCache(make: () => QueryClient, account: QueryKey) {
  let now: SessionCache = { client: make(), n: 0 };
  const subs = new Set<() => void>();
  let epoch = 0;
  let later: string | null = null;
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const settle = (token: string) => {
    const mine = ++epoch;
    later = hidden() ? token : null;
    if (later) return;
    const client = now.client;
    void settleQueries(client, account, token, () => mine !== epoch || client !== now.client);
  };
  const shown = () => {
    if (later && !hidden()) settle(later);
  };
  const offReplaced = onSessionReplaced(() => {
    epoch += 1;
    later = null;
    const writes = now.client.getMutationCache();
    writes.canRun = () => false; // no next try, no new write: the cache is dead
    now.client.clear();
    now = { client: make(), n: now.n + 1 };
    subs.forEach((fn) => fn());
  });
  const offRenewed = onSessionRenewed(settle);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', shown);
  return {
    current: (): SessionCache => now,
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    close: () => {
      offReplaced();
      offRenewed();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', shown);
    },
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
