import { bearer, clearAuthToken, sessionChanged } from './auth-headers';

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

/**
 * A backend answered `status` to a request that carried `sentBearer` (`Bearer <token>`, or '').
 * A 401 to a signed request ends the session — unless the stored token has changed since the
 * request left: a late 401 from before a fresh sign-in must not end the new session.
 */
export function noteAuthStatus(status: number, sentBearer: string): void {
  if (status !== 401 || !sentBearer) return;
  if (bearer() !== sentBearer) return;
  clearAuthToken();
  checkSession();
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
