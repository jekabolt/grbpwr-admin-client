// Entry through the root. Each host keeps its own session (one localStorage per origin), so a team
// host with no live session cannot see that the person is signed in on the root. It asks once:
//
//   team  <slug>.<base>/<page>          no live session → /auth/enter?team=<slug>&next=<page> on root
//   root  /auth/enter                   live root session → IssueHandoff → <slug>.<base>/auth#code=…&next=<page>
//                                       none, or refused  → straight back to <slug>.<base>/<page>
//   team  /auth#code=…&next=<page>      ExchangeHandoff → reopens <page>
//
// Coming back without a session shows this team's log in: the ask is remembered for this tab for a
// minute, so the tab never bounces between the hosts. The root only ever sends a code to the team
// host the request names, and only pages of that host are reopened (`safeNext`).
//
// `log out` on a team host leaves a lasting mark in that host's storage (every tab, every reload):
// while it is there the team never asks the root and refuses a code the root sent on its own
// (`from=enter`); only the person signing in again — the password here, or a team picked in the
// root's list — clears it.

import { currentHost, goToUrl, isTeamSlug, rootUrl, safeNext } from 'lib/host';

const ASKED_KEY = 'lekalo.enter.asked';
const SIGNED_OUT_KEY = 'lekalo.signed-out';
/** The `from=` of a code the root sent without the person picking the team (`/auth/enter`). */
export const FROM_ENTER = 'enter';
export const ASK_WINDOW_MS = 60_000;

export const ENTER_PATH = '/auth/enter';

/** The root address a team host asks: which team, and which of its pages to reopen. */
export function enterPath(slug: string, next: string): string {
  const q = new URLSearchParams({ team: slug });
  const page = safeNext(next);
  if (page) q.set('next', page);
  return `${ENTER_PATH}?${q.toString()}`;
}

/** What `/auth/enter?…` asks for; null when it names no valid team. */
export function parseEnter(search: string): { team: string; next: string } | null {
  const q = new URLSearchParams(search);
  const team = q.get('team') ?? '';
  if (!isTeamSlug(team)) return null;
  return { team, next: safeNext(q.get('next')) };
}

/**
 * The team host's hand-off page for `code`, reopening `next` after the exchange; `from` says who
 * sent it (`signup`, or FROM_ENTER for the root's own answer to an ask).
 */
export function handoffPath(code: string, next = '', from = ''): string {
  const q = new URLSearchParams({ code });
  const page = safeNext(next);
  if (page) q.set('next', page);
  if (from) q.set('from', from);
  return `/auth#${q.toString()}`;
}

/** True when the last ask (ms since epoch, as stored) is older than the window, or there was none. */
export function askDue(stored: string | null, now: number): boolean {
  const at = Number(stored);
  return !stored || !Number.isFinite(at) || now - at >= ASK_WINDOW_MS || now < at;
}

function readAsked(): string | null {
  try {
    return sessionStorage.getItem(ASKED_KEY);
  } catch {
    return String(Date.now()); // no storage: never ask, a loop could not be stopped
  }
}

/** Remember for this tab that the root was asked (or must not be asked: a log out just happened). */
export function markAsked(now = Date.now()): void {
  try {
    sessionStorage.setItem(ASKED_KEY, String(now));
  } catch {
    /* private window */
  }
}

/** The person logged out on this host (any tab, until they sign in again). */
export function signedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

/** `log out` on a team host: no silent entry through the root until the person signs in. */
export function markSignedOut(): void {
  try {
    localStorage.setItem(SIGNED_OUT_KEY, '1');
  } catch {
    /* private window */
  }
  markAsked(); // a storage that refuses the mark still holds this tab for the minute
}

/** The person signed in on this host on purpose. */
export function clearSignedOut(): void {
  try {
    localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    /* private window */
  }
}

/**
 * Whether a tab asks the root: a team host only, never in a dev build that pretends to be a host
 * (one origin for all of them), never after this host's `log out`, once a minute per tab.
 */
export function askVerdict(o: {
  team: boolean;
  devHost: boolean;
  out: boolean;
  asked: string | null;
  now: number;
}): boolean {
  if (!o.team || o.devHost || o.out) return false;
  return askDue(o.asked, o.now);
}

/** Whether this team tab should ask the root before showing its own log in. */
export function shouldAskRoot(): boolean {
  return askVerdict({
    team: currentHost().kind === 'team',
    devHost: !!(import.meta.env.DEV && import.meta.env.VITE_DEV_HOST),
    out: signedOut(),
    asked: readAsked(),
    now: Date.now(),
  });
}

/** Leave for the root's `/auth/enter`, to come back signed in to the page this tab is on. */
export function askRoot(): void {
  markAsked();
  // the fragment stays behind: it never leaves the browser, and may hold a one-time secret
  const { pathname, search } = window.location;
  goToUrl(rootUrl(enterPath(currentHost().slug, `${pathname}${search}`)));
}
