import {
  adoptStoredToken,
  authHeaders,
  bearer,
  clearAuthToken,
  deviceGeneration,
  pageAuthToken,
  readAuthToken,
  sessionChanged,
  writeAuthToken,
} from './auth-headers';

const KEY = 'authToken';
const RELOADS = 'authReloads';
const RELOAD_WINDOW_MS = 30_000;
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
  pulse += 1;
  listeners.forEach((l) => l());
}

function canReload(): boolean {
  try {
    const now = Date.now();
    const previous: number[] = JSON.parse(tab.sessionStorage.getItem(RELOADS) ?? '[]');
    const recent = previous.filter((at) => at <= now && now - at < RELOAD_WINDOW_MS);
    if (recent.length >= 2) return false;
    tab.sessionStorage.setItem(RELOADS, JSON.stringify([...recent, now]));
  } catch {
    // Storage may be disabled. Still leave the old session.
  }
  return true;
}

const departure = new AbortController();
export const pageLeaving = departure.signal;

function leave(): void {
  if (pageLeaving.aborted) return;
  if (!canReload()) {
    adoptStoredToken();
    checkSession();
    return;
  }
  departure.abort();
  tab.location.reload();
}

// Keep the caller pending through navigation. Rejecting would schedule retries.
// Even at the reload limit, drop the request that detected the change.
export const blockedRequest = new Promise<never>(() => {});

/** A single snapshot for both the page check and the outgoing Authorization header. */
export function requestHeaders(): Record<string, string> | null {
  if (pageLeaving.aborted) return null;
  const stored = readAuthToken();
  if (stored && stored !== pageAuthToken()) {
    leave();
    return null;
  }
  return authHeaders(stored);
}

// api.ts swaps a token a change of rights ended. Only a refusal (null) ends the session.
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
  const stored = readAuthToken();
  if (stored && stored !== token) leave();
  return stored === token;
}

async function swap(token: string, startedUnder: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!stillCurrent(token)) return;
    let next: string | null | undefined;
    try {
      next = await refresh(bearer(token));
    } catch (e) {
      if ((e as { status?: number })?.status !== 503 || attempt > 0) return;
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      continue;
    }
    if (!stillCurrent(token) || next === undefined) return;
    if (!next || !writeAuthToken(next, startedUnder, token)) clearAuthToken(token);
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
    await locks.request('authSwap', { signal: wait.signal }, () => {
      granted = true;
      clearTimeout(timer);
      return run();
    });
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
  tab.addEventListener('storage', (e) => {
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
}
