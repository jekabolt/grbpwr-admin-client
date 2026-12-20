// A one-time code that one of our hosts sends to another (a hand-off into a team, the root's sign-in
// code from `teams`) is spent only in the browser that asked for it:
//
//   sender    a random verifier → a cookie `lk_hs_<id>` of the parent domain (60 seconds), and
//             sha256(verifier) as the challenge of the call that issues the code
//   link      <host>/…#code=<code>&hs=<id>     the cookie's name, never its value
//   receiver  the cookie is there → spend the code with the verifier, delete the cookie at once
//             no cookie (a link from someone else) → nothing is spent, this browser's session stays
//
// Every call that issues such a code takes the challenge (IssueHandoff, VerifyEmail, AcceptInvite,
// the console's EnterTeam, IssueRootSignInCode) and the server spends it only with the verifier, so
// the hand-shake starts BEFORE the call and the same one rides in the link. Every host of the
// product reads the cookie (`Domain=<base>`); a dev build that pretends to be a host has one origin,
// so its cookie has no domain.
//
// A provider's return (`/auth/oauth#code=…`, no `hs`): the start is a hand-shake of ten minutes
// (the server's own limit on the round trip) whose challenge rides in the start form; the server
// binds the code to it. The mark `lk_pv_<contour>` names that hand-shake, and the return takes it
// (takeProviderStart) and spends the code with its verifier. Any return ends the attempt: success,
// error, cancel, or back from the provider through the page cache (dropProviderStart).
//
// No Web Crypto or no cookies: no hand-shake, and no call that would issue a code (`cookies
// required`, requireHandshake).

import {
  browserJar,
  cookieAttributes as attributes,
  type CookieJar,
  envName,
  readCookie,
} from 'lib/auth-cookie';
import { contourUrl, currentHost, goToUrl, type HostInfo, isTeamSlug, teamUrl } from 'lib/host';

import { FROM_ENTER, handoffPath } from './enter';

const PREFIX = 'lk_hs_';
const TTL_S = 60;
const PROVIDER = 'lk_pv';
const PROVIDER_TTL_S = 600;
const ID = /^[0-9a-f]{16}$/;
const VERIFIER = /^[A-Za-z0-9_-]{43}$/;

export interface Handshake {
  /** The cookie's name in the link (`hs=`). */
  id: string;
  /** sha256(verifier), 64 lowercase hex: what the issuing call takes. */
  challenge: string;
}

export { cookieDomain, type CookieJar } from 'lib/auth-cookie';

/** The word a page shows when this browser cannot keep a hand-shake: nothing was asked for. */
export const COOKIES_REQUIRED = 'cookies required';

/** Thrown by requireHandshake; `isNoCookies` tells it from a server's refusal. */
export class NoCookies extends Error {
  constructor() {
    super(COOKIES_REQUIRED);
    this.name = 'NoCookies';
  }
}

export const isNoCookies = (e: unknown): boolean => e instanceof NoCookies;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Start a hand-shake before asking for a code. Null when this browser cannot keep one (no Web
 * Crypto, cookies off): the caller asks for nothing (requireHandshake).
 */
export async function startHandshake(
  jar: CookieJar = browserJar,
  ttl = TTL_S,
): Promise<Handshake | null> {
  const c = globalThis.crypto;
  if (!c?.subtle || !c.getRandomValues) return null;
  const id = hex(c.getRandomValues(new Uint8Array(8)));
  const verifier = base64url(c.getRandomValues(new Uint8Array(32)));
  let challenge: string;
  try {
    challenge = hex(
      new Uint8Array(await c.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
    );
  } catch {
    return null;
  }
  jar.write(`${PREFIX}${id}=${verifier}; ${attributes(ttl)}`);
  return readCookie(jar, PREFIX + id) === verifier ? { id, challenge } : null;
}

/** startHandshake, or NoCookies before any call goes out. */
export async function requireHandshake(jar: CookieJar = browserJar): Promise<Handshake> {
  const hs = await startHandshake(jar);
  if (!hs) throw new NoCookies();
  return hs;
}

// a page load spends a code once, whatever React re-runs: the verifier read stays readable
const taken = new Map<string, string>();

/**
 * The verifier of hand-shake `id` when this browser started it, else ''. The cookie is deleted at
 * once; the same page asking again gets the same answer.
 */
export function takeHandshake(id: string, jar: CookieJar = browserJar): string {
  if (!ID.test(id)) return '';
  const seen = taken.get(id);
  if (seen !== undefined) return seen;
  const raw = readCookie(jar, PREFIX + id);
  jar.write(`${PREFIX}${id}=; ${attributes(0)}`);
  const verifier = VERIFIER.test(raw) ? raw : '';
  taken.set(id, verifier);
  return verifier;
}

/** The server's own shapes (platformstore/bridge.go): a SHA-256 hex challenge, a PKCE verifier. */
export const validChallenge = (v: unknown): boolean =>
  typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export const validVerifier = (v: unknown): boolean =>
  typeof v === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(v);

let providerTaken: string | null = null;

/**
 * A provider sign-in starts in this browser: a hand-shake of ten minutes whose challenge goes in
 * the start form (the server binds the code to it), named by the mark. Null: no cookies, no start.
 */
export async function startProviderHandshake(
  jar: CookieJar = browserJar,
): Promise<Handshake | null> {
  dropProviderStart(jar);
  const hs = await startHandshake(jar, PROVIDER_TTL_S);
  if (!hs) return null;
  providerTaken = null;
  jar.write(`${envName(PROVIDER)}=${hs.id}; ${attributes(PROVIDER_TTL_S)}`);
  return readCookie(jar, envName(PROVIDER)) === hs.id ? hs : null;
}

/**
 * The verifier of the provider sign-in that came back, when this browser started it, else ''. The
 * mark and its hand-shake are deleted at once (any return ends the attempt); the same page asking
 * again gets the same answer.
 */
export function takeProviderStart(jar: CookieJar = browserJar): string {
  if (providerTaken !== null) return providerTaken;
  const id = readCookie(jar, envName(PROVIDER));
  jar.write(`${envName(PROVIDER)}=; ${attributes(0)}`);
  providerTaken = ID.test(id) ? takeHandshake(id, jar) : '';
  return providerTaken;
}

/** The attempt is over without a return (back from the provider): its mark and hand-shake go. */
export function dropProviderStart(jar: CookieJar = browserJar): void {
  const id = readCookie(jar, envName(PROVIDER));
  if (!id) return;
  jar.write(`${envName(PROVIDER)}=; ${attributes(0)}`);
  if (ID.test(id)) jar.write(`${PREFIX}${id}=; ${attributes(0)}`);
}

const SIGNUP = 'lk_su';
const SIGNUP_TTL_S = 24 * 3600;

const normEmail = (email: string): string => email.trim().toLowerCase();

/**
 * A registration of `email` was sent from this browser (the form, or `send code` again, once the
 * server took it): the link in its letter may sign that account in here. A day, the letter's life.
 */
export function markSignupStart(email: string, jar: CookieJar = browserJar): void {
  const e = normEmail(email);
  if (!e) return;
  jar.write(`${envName(SIGNUP)}=${encodeURIComponent(e)}; ${attributes(SIGNUP_TTL_S)}`);
}

/** The email whose registration this browser sent, '' when none. */
export function signupEmail(jar: CookieJar = browserJar): string {
  const raw = readCookie(jar, envName(SIGNUP));
  if (!raw) return '';
  try {
    const e = normEmail(decodeURIComponent(raw));
    return e.includes('@') ? e : '';
  } catch {
    return '';
  }
}

/** Whether a confirmed account is the one this browser registered. */
export function isSignupEmail(confirmed: string | undefined, marked: string): boolean {
  return !!marked && normEmail(confirmed ?? '') === marked;
}

/** The letter signed the person in: the mark is spent. */
export function clearSignupStart(jar: CookieJar = browserJar): void {
  jar.write(`${envName(SIGNUP)}=; ${attributes(0)}`);
}

/** Tests: forget what this page load has taken. */
export function resetTaken(): void {
  taken.clear();
  providerTaken = null;
}

/**
 * The verifier a team host spends a hand-off fragment with, or '' when it must not be spent: no
 * hand-shake named, none this browser started, or the root's own answer to an ask after this
 * host's `log out` (`out`).
 */
export function handoffVerifier(
  f: { code: string; hs: string; from: string },
  take: (id: string) => string,
  out: boolean,
): string {
  if (!f.code || !f.hs) return '';
  if (out && f.from === FROM_ENTER) return '';
  return take(f.hs);
}

/** `url` with `hs=<id>` in its fragment; as it is without a hand-shake. */
export function withHandshake(url: string, hs: Handshake | null): string {
  if (!hs) return url;
  const at = url.indexOf('#');
  if (at < 0) return `${url}#hs=${hs.id}`;
  return `${url}${at === url.length - 1 ? '' : '&'}hs=${hs.id}`;
}

/** The team page that spends hand-off `code` in this browser (hand-shake `hs`). */
export function handoffUrl(
  slug: string,
  code: string,
  hs: Handshake | null,
  next = '',
  from = '',
): string {
  return teamUrl(slug, withHandshake(handoffPath(code, next, from), hs));
}

/**
 * Where an IssueHandoff answer for `slug` leads: its code spent on that team's page, else the
 * server's address when it is one of this contour (contourUrl), else the team's own address. A slug
 * that is not one team address is refused like a team that does not exist.
 */
export function handoffTarget(
  slug: string,
  answer: { code?: string; url?: string },
  hs: Handshake | null,
  h: HostInfo = currentHost(),
): string {
  if (!isTeamSlug(slug)) throw new Error('no team');
  if (answer.code) return teamUrl(slug, withHandshake(handoffPath(answer.code), hs), h);
  return contourUrl(answer.url, h) || teamUrl(slug, '/', h);
}

/**
 * Go spend a hand-off code another call issued (an invite accepted, the console entering a team):
 * `hs` is the hand-shake whose challenge that call carried.
 */
export function goToHandoff(slug: string, code: string, hs: Handshake | null, from = ''): void {
  goToUrl(handoffUrl(slug, code, hs, '', from));
}
