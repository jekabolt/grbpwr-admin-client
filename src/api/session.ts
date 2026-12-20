import {
  authHeaders,
  pageScope,
  pageMatchesStorage,
  pageRootToken,
  memberPage,
  operatorPage,
  tokenKey,
  teamHeaders,
  GENERATION,
  forgetDevice,
  bearer,
  clearAuthToken,
  deviceGeneration,
  onSessionReplaced,
  pageAuthToken,
  readAuthToken,
  sessionChanged,
  writeAuthToken,
} from './auth-headers';

import type { RequestScope } from './request-scope';
const KEY = tokenKey(pageScope);
const RELOADS = pageScope === 'legacy' ? 'authReloads' : 'authReloads.' + KEY;
const RELOAD_WINDOW_MS = 30_000;
const RELOAD_RETRY_MS = 3000;
const SETTLE_MS = 1500;
const REFRESH_MS = 10_000;
const LOCK_WAIT_MS = 15_000;
const tab = globalThis.window;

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
  if ((memberPage || operatorPage) && !pageMatchesStorage()) return leave();
  pulse += 1;
  listeners.forEach((l) => l());
}

function parseReloads(raw: string | null): number[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) && value.every(Number.isFinite) ? value : [];
  } catch {
    return [];
  }
}

// A page that got an answer under its token is not in a swap loop: an admin clicking several
// rights in a row swaps and reloads this page each time, and none of it may count against it.
let answered = false;
export function noteAuthOk(): void {
  if (answered || pageLeaving.aborted) return;
  answered = true;
  try {
    tab.sessionStorage.removeItem(RELOADS);
  } catch {
    // The next swap reads the history itself and fails closed.
  }
}

function recentSwaps(): number[] {
  const now = Date.now();
  return parseReloads(tab.sessionStorage.getItem(RELOADS)).filter(
    (at) => at <= now && now - at < RELOAD_WINDOW_MS,
  );
}

// Check both storage operations before contacting the server. Repair malformed history
// here; a timestamp is added only once this tab has stored a new token.
function swapAllowed(): boolean {
  try {
    const recent = recentSwaps();
    if (recent.length >= (memberPage ? 1 : 2)) return false;
    tab.sessionStorage.setItem(RELOADS, JSON.stringify(recent));
    return true;
  } catch {
    return false;
  }
}

const departure = new AbortController();
export const pageLeaving = departure.signal;

// A header snapshot expires on departure or when this tab changes its sign-in.
let binding = new AbortController();
onSessionReplaced(() => {
  const previous = binding;
  binding = new AbortController();
  previous.abort();
});

export function sessionSignal(signal?: AbortSignal): AbortSignal {
  return AbortSignal.any([pageLeaving, binding.signal, ...(signal ? [signal] : [])]);
}

export function leave(): void {
  if (pageLeaving.aborted) return;
  departure.abort();
  setInterval(() => tab.location.reload(), RELOAD_RETRY_MS);
  tab.location.reload();
}

export function endAccount(): void {
  if (!pageMatchesStorage()) return leave();
  try {
    forgetDevice();
  } finally {
    leave();
  }
}

function signOutAndLeave(token: string): void {
  clearAuthToken(token);
  leave();
}

// Keep the caller pending through navigation. Rejecting would schedule retries.
export const blockedRequest = new Promise<never>(() => {});

/** A single snapshot for both the page check and the outgoing Authorization header. */
export function requestHeaders(scope: RequestScope = 'workspace'): Record<string, string> | null {
  if (pageLeaving.aborted) return null;
  if ((memberPage || operatorPage) && !pageMatchesStorage()) {
    leave();
    return null;
  }
  const stored = readAuthToken();
  if (stored && stored !== pageAuthToken()) {
    leave();
    return null;
  }
  if (scope === 'profileReturn') scope = pageScope === 'root' ? 'root' : 'workspace';
  if (scope === 'public') return {};
  if (scope === 'receiver') return teamHeaders();
  if (pageScope === 'legacy') return authHeaders(stored);
  if (scope === 'device' && operatorPage) return authHeaders(stored);
  // JoinTeam requires both an account and the target of the public join link.
  if (scope === 'join')
    return typeof pageScope === 'object' && pageRootToken() ? authHeaders(pageRootToken()) : null;
  if (scope === 'device') scope = memberPage ? 'root' : 'console';
  if (scope === 'root') return memberPage ? authHeaders(pageRootToken(), false) : {};
  if (scope === 'console') return pageScope === 'console' ? authHeaders(stored, false) : {};
  if (typeof pageScope !== 'object' || !stored) return null;
  return authHeaders(stored);
}

// api.ts swaps a token a change of rights ended. A refusal returns null.
type Refresher = (sentBearer: string, signal: AbortSignal) => Promise<string | null>;
let refresher: Refresher | null = null;

export function onRefreshSession(fn: Refresher): void {
  refresher = fn;
}

let inFlight: { bearer: string; done: Promise<void> } | null = null;

// Bound the lock even if a transport ignores abort. undefined leaves the old token for
// the next 401. Abort also closes the underlying fetch.
async function refresh(sentBearer: string): Promise<string | null | undefined> {
  if (!refresher) return;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
      controller.abort();
    }, REFRESH_MS);
  });
  try {
    return await Promise.race([refresher(sentBearer, controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

// Recheck after each wait, including lock acquisition. A sign-in in this tab has
// already rebound the page. A different tab's replacement requires a fresh page.
function stillCurrent(token: string): boolean {
  if (pageLeaving.aborted || pageAuthToken() !== token) return false;
  if ((memberPage || operatorPage) && !pageMatchesStorage()) {
    leave();
    return false;
  }
  const stored = readAuthToken();
  if (stored && stored !== token) leave();
  return stored === token;
}

async function swap(token: string, startedUnder: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!stillCurrent(token)) return;
    if (!swapAllowed()) return memberPage ? endAccount() : signOutAndLeave(token);
    let next: string | null | undefined;
    try {
      next = await refresh(bearer(token));
    } catch (e) {
      if ((e as { status?: number })?.status !== 503 || attempt > 0) return;
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      continue;
    }
    if (!stillCurrent(token) || next === undefined) return;
    if (!next || !writeAuthToken(next, startedUnder, token)) return signOutAndLeave(token);
    try {
      // Read again: a good answer may have cleared the history while the swap was in flight.
      tab.sessionStorage.setItem(RELOADS, JSON.stringify([...recentSwaps(), Date.now()]));
    } catch {
      // Storage became unwritable during refresh. Remove only our own swap.
      return signOutAndLeave(next);
    }
    leave();
    return;
  }
}

async function withSwapLock(run: () => Promise<void>): Promise<void> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return run();

  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), LOCK_WAIT_MS);
  let granted = false;
  try {
    await locks.request(
      pageScope === 'legacy' ? 'authSwap' : 'authSwap.' + KEY,
      { signal: wait.signal },
      () => {
        granted = true;
        clearTimeout(timer);
        return run();
      },
    );
  } catch (e) {
    if (granted) throw e;
    // Lock access denied or a frozen holder. Recheck storage just as on grant.
    await run();
  } finally {
    clearTimeout(timer);
  }
}

/** A late 401 cannot end a newer sign-in. Coalesce refusals here and across tabs. */
export function noteAuthStatus(status: number, sentBearer: string): void {
  if (pageLeaving.aborted || status !== 401 || !sentBearer || inFlight?.bearer === sentBearer)
    return;
  const token = pageAuthToken();
  if (!token || bearer(token) !== sentBearer) return;
  const startedUnder = deviceGeneration();
  const done = withSwapLock(() => swap(token, startedUnder)).finally(() => {
    if (inFlight?.done === done) inFlight = null;
  });
  inFlight = { bearer: sentBearer, done };
}

/** The swap under way, for tests. */
export function refreshInFlight(): Promise<void> | undefined {
  return inFlight?.done;
}

if (tab) {
  // Capture runs before the app's unsaved-work guards, even ones registered earlier.
  tab.addEventListener(
    'beforeunload',
    (event) => {
      if (pageLeaving.aborted) event.stopImmediatePropagation();
    },
    { capture: true },
  );
  tab.addEventListener('storage', (e) => {
    if (memberPage || operatorPage) {
      if (e.key === null || e.key === KEY || e.key === GENERATION || e.key === tokenKey('root')) {
        if (!pageMatchesStorage()) leave();
      }
      return;
    }
    if (e.key !== KEY && e.key !== null) return;
    if (e.key === KEY) {
      if (e.oldValue && e.newValue && e.oldValue !== e.newValue) return leave();
      sessionChanged(e.oldValue, e.newValue);
    }
    checkSession();
  });
  // A background tab's timers are throttled. Look again when the person comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkSession();
  });
  tab.addEventListener('focus', checkSession);
  tab.addEventListener('pageshow', checkSession);
}
