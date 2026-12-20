import type { TeamRef } from 'api/proto-http/auth';
import { browserJar, cookieAttributes, type CookieJar, envName, readCookie } from 'lib/auth-cookie';

// After a root sign-in the person goes straight to the team they were last in; the list shows only
// when there is none, or it is gone or not open yet. Every team host writes its slug when its
// workspace loads (lib/workspace/provider.tsx), on the base domain, so the root reads it. Only a
// real sign-in at the root goes on its own (markFreshSignIn): the `teams` link of a team host asks
// for the list and gets it.

const LAST = 'lk_lt';
const LAST_TTL_S = 365 * 24 * 3600;
const FRESH = 'rootFreshSignIn';
const FRESH_TTL_MS = 2 * 60_000;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function rememberLastTeam(slug: string, jar: CookieJar = browserJar): void {
  if (!SLUG.test(slug) || readCookie(jar, envName(LAST)) === slug) return;
  jar.write(`${envName(LAST)}=${slug}; ${cookieAttributes(LAST_TTL_S)}`);
}

export function lastTeam(jar: CookieJar = browserJar): string {
  const slug = readCookie(jar, envName(LAST));
  return SLUG.test(slug) ? slug : '';
}

/** `slug` when it is one of the person's teams and open; '' otherwise (the list shows). */
export function openableTeam(teams: TeamRef[], slug: string): string {
  if (!slug) return '';
  const t = teams.find((x) => x.slug === slug);
  return t && t.ready && !t.awaitingApproval ? slug : '';
}

/** The person signed in at the root just now (password or a provider): the next list may skip. */
export function markFreshSignIn(now = Date.now()): void {
  try {
    sessionStorage.setItem(FRESH, String(now));
  } catch {
    /* private window: the list shows */
  }
}

/** Once: whether the list was reached by a sign-in a moment ago. */
export function takeFreshSignIn(now = Date.now()): boolean {
  try {
    const at = Number(sessionStorage.getItem(FRESH));
    sessionStorage.removeItem(FRESH);
    return at > 0 && now >= at && now - at < FRESH_TTL_MS;
  } catch {
    return false;
  }
}
