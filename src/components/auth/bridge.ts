// The `teams` link of a team host. The root's list of the person's teams takes a root token, and a
// team host holds only its own (one localStorage per origin), so the plain link to the root's log in
// landed on the public log in. Now the click trades the team session for a one-time root sign-in
// code (IssueRootSignInCode: 60 seconds, single use, bound to this browser by a hand-shake,
// handshake.ts) and opens the root's `/auth/oauth#code=…&hs=…`, which signs the root in:
//
//   team  click `teams`        hand-shake → IssueRootSignInCode(challenge) → <base>/auth/oauth#code=…&hs=<id>
//   root  /auth/oauth          no cookie `hs` → nothing spent (a live root session stays, else `link expired`)
//                              cookie → ExchangeSignInCode(verifier): a limited root session of at most
//                              an hour; a live root session of the same person that lasts longer stays
//
// The limited root lists the teams and opens them; `new workspace` asks for the site's own log in
// first (the server answers anything else `full_sign_in`). Any refusal (a backend without the
// call, a session the server ended, no hand-shake) follows the link as it is. A click with a
// modifier (new tab or window) keeps the browser's own behaviour.

import { authService, authServiceWith } from 'api/api';
import type { InvitedTeam, TeamRef } from 'api/proto-http/auth';
import { goToUrl, rootUrl } from 'lib/host';

import { errMessage, errStatus } from './api-error';
import {
  type CookieJar,
  handoffTarget,
  requireHandshake,
  startHandshake,
  takeHandshake,
  withHandshake,
} from './handshake';

/** Where `openTeams` goes without a code: the root's log in, which shows the list to a root session. */
export const TEAMS_HREF_PATH = '/login';

/** The site's address of a header's `join`: the invite accepted there, with its full sign-in. */
export const invitePath = (slug: string): string => `/invite/${encodeURIComponent(slug)}`;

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

/** The root page that spends `code` (the hand-shake rides next to it: withHandshake). */
export function bridgePath(code: string): string {
  return `/auth/oauth#${new URLSearchParams({ code }).toString()}`;
}

/**
 * After a root code was spent: which session the root keeps. `same`: the stored session is this
 * person's and lasts longer (a 30-day root must not turn into the bridge's hour) → kept. `other`:
 * the stored session is someone else's (even an expired one) and the code was not bound to this
 * browser → kept, a planted link cannot switch the account. `fresh`: the new token. Whose a token
 * is comes from the tokens, never from the address; the owner is compared before the expiry.
 */
export function keptRoot(
  stored: string | null,
  fresh: string,
  bound: boolean,
  nowMs = Date.now(),
): 'same' | 'other' | 'fresh' {
  const s = tokenClaims(stored);
  if (!s) return 'fresh';
  const f = tokenClaims(fresh);
  if (!f || s.uid !== f.uid) return bound ? 'fresh' : 'other';
  if (s.exp * 1000 <= nowMs + 60_000) return 'fresh';
  return s.exp >= f.exp ? 'same' : 'fresh';
}

const LIMITED_KEY = 'lekalo.root.limited';
const NEXT_KEY = 'lekalo.root.next';
const NEXT_TTL_MS = 10 * 60_000;

function mark(token: string | null): string {
  const c = tokenClaims(token);
  return c ? `${c.uid}:${c.exp}` : '';
}

/** The root session that came from `teams` (the server limits it, see bridge flow above). */
export function markLimitedRoot(token: string): void {
  try {
    localStorage.setItem(LIMITED_KEY, mark(token));
  } catch {
    /* the server still answers full_sign_in */
  }
}

/** True when `token` is the root session `teams` opened. */
export function isLimitedRoot(token: string | null): boolean {
  const m = mark(token);
  try {
    return !!m && localStorage.getItem(LIMITED_KEY) === m;
  } catch {
    return false;
  }
}

/** The server's word for a call a limited root may not make: the site's own log in first. */
export function isFullSignIn(e: unknown): boolean {
  return errStatus(e) === 400 && errMessage(e).includes('full_sign_in');
}

/** The root page to reopen after the next log in (this tab, ten minutes). */
export function rememberRootNext(path: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ path, at: now }));
  } catch {
    /* lands on the list */
  }
}

/** The page rememberRootNext kept, once; '' when none or stale. */
export function takeRootNext(now = Date.now()): string {
  try {
    const raw = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
    const v = raw ? (JSON.parse(raw) as { path?: unknown; at?: unknown }) : null;
    if (!v || typeof v.path !== 'string' || typeof v.at !== 'number') return '';
    if (now - v.at > NEXT_TTL_MS || now < v.at) return '';
    return v.path.startsWith('/') && !v.path.startsWith('//') ? v.path : '';
  } catch {
    return '';
  }
}

/** Leave this team host for the root's list of the person's teams, signed in. */
export async function openTeams(): Promise<void> {
  try {
    const hs = await startHandshake();
    if (hs) {
      const r = await authService.IssueRootSignInCode({ challenge: hs.challenge });
      if (r.code) {
        goToUrl(rootUrl(withHandshake(bridgePath(r.code), hs)));
        return;
      }
    }
  } catch {
    /* follow the link as it is */
  }
  goToUrl(rootUrl(TEAMS_HREF_PATH));
}

// The list behind a team host's name (header). The same trade as `openTeams`, spent on this page: the
// code is asked with the challenge of a hand-shake this page started and spent at once with its
// verifier (the cookie is read and deleted in the same breath). The root token it opens (at most
// an hour, limited by the server to the list and the hand-off) stays in this page's memory, never
// in storage, and is sent only on these two calls.

/** The person's teams, the teams they are invited to, and the root session that lists them (memory only). */
export interface OwnTeams {
  teams: TeamRef[];
  invites: InvitedTeam[];
  root: string;
}

type BridgeApi = Pick<typeof authService, 'IssueRootSignInCode' | 'ExchangeSignInCode'>;
type RootApi = (headers: Record<string, string>) => Pick<typeof authService, 'ListMyTeams'>;

/** The teams of the person signed in on this team host; throws when the bridge refuses. */
export async function listOwnTeams(
  api: BridgeApi = authService,
  jar?: CookieJar,
  withRoot: RootApi = authServiceWith,
): Promise<OwnTeams> {
  const hs = await startHandshake(jar);
  if (!hs) throw new Error('no hand-shake');
  const { code } = await api.IssueRootSignInCode({ challenge: hs.challenge });
  const verifier = takeHandshake(hs.id, jar);
  if (!code || !verifier) throw new Error('no code');
  const r = await api.ExchangeSignInCode({ code, verifier });
  if (!r.token) throw new Error('no token');
  return { teams: r.teams ?? [], invites: await ownInvites(r.token, withRoot), root: r.token };
}

// The invites ride on the site's list (ListMyTeams.invites); a server without them, or a refusal,
// leaves the list as it was: the teams still show.
async function ownInvites(root: string, withRoot: RootApi): Promise<InvitedTeam[]> {
  try {
    const r = await withRoot({ 'Grpc-Metadata-Authorization': `Bearer ${root}` }).ListMyTeams({});
    return (r.invites ?? []).filter((i) => !!i.slug);
  } catch {
    return [];
  }
}

/** Into team `slug` from the list: a hand-off the root asks for, spent only in this browser. */
export async function openOwnTeam(
  root: string,
  slug: string,
  withRoot: (
    headers: Record<string, string>,
  ) => Pick<typeof authService, 'IssueHandoff'> = authServiceWith,
  jar?: CookieJar,
): Promise<string> {
  // no cookies: nothing is asked (handshake.ts requireHandshake); the caller falls back to the link
  const hs = await requireHandshake(jar);
  const r = await withRoot({ 'Grpc-Metadata-Authorization': `Bearer ${root}` }).IssueHandoff({
    teamSlug: slug,
    challenge: hs.challenge,
  });
  return handoffTarget(slug, r, hs);
}
