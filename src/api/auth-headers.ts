import { isWorkspaceAddress } from 'constants/workspace-slug';
import { currentHost } from 'lib/host';

export type Scope = 'root' | 'console' | 'legacy' | { team: string };
export const TEAM_PREFIX = 'authToken.team.';
export const GENERATION = 'lekalo.signout.generation';
const host = currentHost();
export const pageScope: Scope = host.kind === 'team' ? { team: host.slug } : host.kind;
// An operator visit stays in this tab. It never replaces a member's local token.
const operatorKey = host.kind === 'team' ? 'authToken.operator.' + host.slug : '';
function operatorToken(): string | null {
  try {
    if (!operatorKey) return null;
    const value = JSON.parse(sessionStorage.getItem(operatorKey) || 'null');
    return value?.generation === deviceGeneration() ? value.token : null;
  } catch {
    return null;
  }
}
export const operatorPage = !!operatorToken();
export const memberPage = !operatorPage && (host.kind === 'team' || host.kind === 'root');

export function writeOperatorToken(token: string, started: string): boolean {
  if (!operatorKey || !token || !pageMatchesStorage() || started !== deviceGeneration())
    return false;
  try {
    sessionStorage.setItem(operatorKey, JSON.stringify({ generation: started, token }));
    return operatorToken() === token;
  } catch {
    return false;
  }
}

export function tokenKey(scope: Scope): string {
  if (typeof scope === 'string') return scope === 'legacy' ? 'authToken' : 'authToken.' + scope;
  if (!isWorkspaceAddress(scope.team)) throw new Error('invalid workspace');
  return TEAM_PREFIX + scope.team;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

if (host.kind !== 'legacy' && typeof window !== 'undefined') {
  try {
    for (const key of [
      'authToken',
      'authSignOutSeen',
      'lekalo.enter.asked',
      'lekalo.signed-out',
      'lekalo.root.limited',
    ]) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  } catch {
    // Older keys never participate in a scoped lookup.
  }
}

export function deviceGeneration(): string {
  return read(GENERATION) ?? '0';
}

function removeMembers() {
  localStorage.removeItem(tokenKey('root'));
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith(TEAM_PREFIX)) localStorage.removeItem(key);
  }
}

export function markDeviceSignedOut() {
  localStorage.setItem(GENERATION, String(Number(deviceGeneration()) + 1));
}

export function forgetDevice() {
  if (operatorPage) {
    sessionStorage.removeItem(operatorKey);
    return;
  }
  markDeviceSignedOut();
  if (memberPage) removeMembers();
  else localStorage.removeItem(tokenKey(pageScope));
}

export function readToken(scope: Scope): string | null {
  return read(tokenKey(scope));
}

// Existing guards only have access to their own page. Account RPCs on workspace
// pages must explicitly request the separately bound root scope.
export function readAuthToken(): string | null {
  return operatorPage ? operatorToken() : readToken(pageScope);
}

let pageToken = typeof window === 'undefined' ? undefined : readAuthToken();
let initialRoot = memberPage ? readToken('root') : null;
const generation = deviceGeneration();

export function pageAuthToken(): string | null {
  return pageToken === undefined ? readAuthToken() : pageToken;
}

export function pageRootToken(): string | null {
  return pageScope === 'root' ? pageAuthToken() : initialRoot;
}

export function pageMatchesStorage(): boolean {
  if (typeof window === 'undefined') return true;
  return (
    (!memberPage || (deviceGeneration() === generation && readToken('root') === pageRootToken())) &&
    readAuthToken() === pageAuthToken()
  );
}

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

let refused: (token: string) => void = () => undefined;
export function onRefusedSignIn(fn: (token: string) => void): void {
  refused = fn;
}

// The public join route can sign in once, before it opens any member page.
export function writeJoinedAccount(token: string, started: string): boolean {
  if (
    !memberPage ||
    typeof pageScope !== 'object' ||
    pageRootToken() ||
    pageAuthToken() ||
    !token ||
    started !== deviceGeneration() ||
    !pageMatchesStorage()
  )
    return false;
  try {
    removeMembers();
    localStorage.setItem(tokenKey('root'), token);
    if (started !== deviceGeneration()) {
      if (readToken('root') === token) localStorage.removeItem(tokenKey('root'));
      refused(token);
      return false;
    }
    initialRoot = token;
    return pageMatchesStorage();
  } catch {
    return false;
  }
}
export function writeWorkspaceToken(
  slug: string,
  token: string,
  startedUnder: string,
  expected: string | null,
): boolean {
  const scope = { team: slug };
  if (
    !token ||
    !pageRootToken() ||
    !pageMatchesStorage() ||
    startedUnder !== deviceGeneration() ||
    readToken(scope) !== expected
  )
    return false;
  try {
    localStorage.setItem(tokenKey(scope), token);
    if (startedUnder !== deviceGeneration() || readToken('root') !== pageRootToken()) {
      if (readToken(scope) === token) localStorage.removeItem(tokenKey(scope));
      return false;
    }
    if (typeof pageScope === 'object' && pageScope.team === slug && !expected) pageToken = token;
    return true;
  } catch {
    return false;
  }
}

export function writeAuthToken(token: string, startedUnder: string, swapFrom?: string): boolean {
  if (!token) return false;
  if (startedUnder !== deviceGeneration()) {
    refused(token);
    return false;
  }
  const before = readAuthToken();
  if (swapFrom !== undefined && before !== swapFrom) return false;
  if (operatorPage) return swapFrom !== undefined && writeOperatorToken(token, startedUnder);
  if (memberPage && !pageMatchesStorage()) return false;
  if (typeof pageScope === 'object') {
    // Member entry is the only way to bind a workspace. Interactive logins
    // are handled by the root document.
    return (
      swapFrom !== undefined && writeWorkspaceToken(pageScope.team, token, startedUnder, swapFrom)
    );
  }
  try {
    if (pageScope === 'root' && before !== token) removeMembers();
    localStorage.setItem(tokenKey(pageScope), token);
    if (memberPage && startedUnder !== deviceGeneration()) {
      if (readAuthToken() === token) localStorage.removeItem(tokenKey(pageScope));
      refused(token);
      return false;
    }
  } catch {
    if (swapFrom !== undefined || memberPage) return false;
  }
  if (swapFrom === undefined) {
    pageToken = token;
    sessionChanged(before, token);
  }
  return true;
}

export function clearAuthToken(swapFrom?: string): void {
  const before = readAuthToken();
  if (!before || before !== (swapFrom ?? pageAuthToken())) return;
  try {
    if (pageScope === 'root' || operatorPage) forgetDevice();
    else localStorage.removeItem(tokenKey(pageScope));
  } catch {
    // Blocked storage.
  }
  if (swapFrom === undefined) sessionChanged(before, null);
}

export function bearer(token: string | null): string {
  return token ? `Bearer ${token}` : '';
}

export function teamHeader(): string {
  return host.kind === 'team' || host.kind === 'legacy' ? host.slug : '';
}

export function teamHeaders(): Record<string, string> {
  const team = teamHeader();
  return team ? { 'Grpc-Metadata-X-Team': team } : {};
}

export function authHeaders(token: string | null, workspace = true): Record<string, string> {
  const headers: Record<string, string> = workspace ? teamHeaders() : {};
  if (token) headers['Grpc-Metadata-Authorization'] = bearer(token);
  return headers;
}
