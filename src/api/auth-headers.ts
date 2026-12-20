import { currentHost } from 'lib/host';

import { markSeen } from './signout-mark';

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

export function onSessionReplaced(fn: () => void): () => void {
  replaced.add(fn);
  return () => {
    replaced.delete(fn);
  };
}

export function sessionChanged(before: string | null, after: string | null): void {
  if (before && before !== after) replaced.forEach((fn) => fn());
}

export function writeAuthToken(token: string): void {
  const before = readAuthToken();
  // written under the device's current log-out generation: a log out it has seen (signout-mark.ts)
  markSeen();
  try {
    localStorage.setItem(KEY, token);
  } catch {
    /* private window: the session lasts this tab only */
  }
  sessionChanged(before, token);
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
