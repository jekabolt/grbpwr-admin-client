// The `teams` link of a team host. The root's list of the person's teams takes a root token, and a
// team host holds only its own (one localStorage per origin), so the plain link to the root's log in
// landed on the public log in. Now the click trades the team session for a one-time root sign-in
// code (IssueRootSignInCode: 60 seconds, single use, spendable only from this browser's address)
// and opens the root's `/auth/oauth#code=…`, which signs the root in and shows the list:
//
//   team  click `teams`        IssueRootSignInCode → <base>/auth/oauth#code=…&uid=<person>
//   root  /auth/oauth          a live root session of the same person → kept, the code left to expire
//                              otherwise → ExchangeSignInCode (a root session of at most an hour)
//
// Any refusal (a backend without the call, a session the server ended) follows the link as it is.
// A click with a modifier (new tab or window) keeps the browser's own behaviour.

import type { MouseEvent } from 'react';

import { authService } from 'api/api';
import { readAuthToken } from 'api/auth-headers';
import { goToUrl, rootUrl } from 'lib/host';

/** Where the link goes without a code: the root's log in, which shows the list to a root session. */
export const TEAMS_HREF_PATH = '/login';

/** The person and the expiry (unix seconds) of a platform token; null when it carries neither. */
export function tokenClaims(token: string | null): { uid: string; exp: number } | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const c = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))) as {
      uid?: unknown;
      exp?: unknown;
    };
    const uid = typeof c.uid === 'number' || typeof c.uid === 'string' ? String(c.uid) : '';
    const exp = typeof c.exp === 'number' && Number.isFinite(c.exp) ? c.exp : 0;
    return uid && exp ? { uid, exp } : null;
  } catch {
    return null;
  }
}

/** The root page that spends `code`, saying whose it is (the root keeps that person's live session). */
export function bridgePath(code: string, uid: string): string {
  const q = new URLSearchParams({ code });
  if (uid) q.set('uid', uid);
  return `/auth/oauth#${q.toString()}`;
}

/** The person a `/auth/oauth` fragment names (`uid=`), or null. */
export function bridgeUid(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('uid') || null;
}

/**
 * True when the root's stored token is `uid`'s and lives a minute more: it is kept and the code is
 * not spent (a 30-day root session must not turn into the bridge's short one).
 */
export function keepRootSession(
  stored: string | null,
  uid: string | null,
  nowMs = Date.now(),
): boolean {
  if (!uid) return false;
  const c = tokenClaims(stored);
  return !!c && c.uid === uid && c.exp * 1000 > nowMs + 60_000;
}

/** Leave this team host for the root's list of the person's teams, signed in. */
export async function openTeams(): Promise<void> {
  const uid = tokenClaims(readAuthToken())?.uid ?? '';
  try {
    const r = await authService.IssueRootSignInCode({});
    if (r.code) {
      goToUrl(rootUrl(bridgePath(r.code, uid)));
      return;
    }
  } catch {
    /* follow the link as it is */
  }
  goToUrl(rootUrl(TEAMS_HREF_PATH));
}

/** The `teams` link's click: a plain click goes through the bridge, a modified one stays the browser's. */
export function onTeamsClick(e: MouseEvent<HTMLAnchorElement>): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  e.preventDefault();
  void openTeams();
}
