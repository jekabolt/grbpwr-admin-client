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
// A provider's return (`/auth/oauth#code=…`, no `hs`) has no challenge of ours: every provider start
// sets the mark `lk_pv` (same attributes, ten minutes, the server's own limit on the round trip),
// and the return spends its code only when the mark is there (takeProviderStart).

import { currentHost, goToUrl, type HostInfo, teamUrl } from 'lib/host';

import { FROM_ENTER, handoffPath } from './enter';

const PREFIX = 'lk_hs_';
const TTL_S = 60;
const PROVIDER = 'lk_pv';
const PROVIDER_TTL_S = 600;
const MARK = /^[0-9a-f]{32}$/;
const ID = /^[0-9a-f]{16}$/;
const VERIFIER = /^[A-Za-z0-9_-]{43}$/;

export interface Handshake {
  /** The cookie's name in the link (`hs=`). */
  id: string;
  /** sha256(verifier), 64 lowercase hex: what the issuing call takes. */
  challenge: string;
}

/** `document.cookie` in the browser; a fake in tests. */
export interface CookieJar {
  read(): string;
  write(cookie: string): void;
}

const browserJar: CookieJar = {
  read: () => (typeof document === 'undefined' ? '' : document.cookie),
  write: (cookie) => {
    if (typeof document !== 'undefined') document.cookie = cookie;
  },
};

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** The cookie's domain: the base when this tab sits on it, '' for one origin (dev, a bare name). */
export function cookieDomain(h: HostInfo, hostname: string, devHost: boolean): string {
  if (devHost || !h.base.includes('.')) return '';
  const host = hostname.toLowerCase();
  return host === h.base || host.endsWith(`.${h.base}`) ? h.base : '';
}

function attributes(maxAge: number): string {
  const loc = typeof window === 'undefined' ? null : window.location;
  const devHost = !!(import.meta.env.DEV && import.meta.env.VITE_DEV_HOST);
  const domain = loc ? cookieDomain(currentHost(), loc.hostname, devHost) : '';
  return [
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
    ...(domain ? [`Domain=${domain}`] : []),
    ...(loc?.protocol === 'https:' ? ['Secure'] : []),
  ].join('; ');
}

function readCookie(jar: CookieJar, name: string): string {
  for (const part of jar.read().split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

/**
 * Start a hand-shake before asking for a code. Null when this browser cannot keep one (no Web
 * Crypto, cookies off): the caller goes without, and the receiving page will not spend the code.
 */
export async function startHandshake(jar: CookieJar = browserJar): Promise<Handshake | null> {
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
  jar.write(`${PREFIX}${id}=${verifier}; ${attributes(TTL_S)}`);
  return readCookie(jar, PREFIX + id) === verifier ? { id, challenge } : null;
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

let providerTaken: boolean | null = null;

/** A provider sign-in starts in this browser: its return may spend the code (ten minutes). */
export function markProviderStart(jar: CookieJar = browserJar): void {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) return;
  providerTaken = null;
  jar.write(
    `${PROVIDER}=${hex(c.getRandomValues(new Uint8Array(16)))}; ${attributes(PROVIDER_TTL_S)}`,
  );
}

/**
 * Whether this browser started the provider sign-in that came back; the mark is deleted at once and
 * the same page asking again gets the same answer.
 */
export function takeProviderStart(jar: CookieJar = browserJar): boolean {
  if (providerTaken !== null) return providerTaken;
  const raw = readCookie(jar, PROVIDER);
  jar.write(`${PROVIDER}=; ${attributes(0)}`);
  providerTaken = MARK.test(raw);
  return providerTaken;
}

const SIGNUP = 'lk_su';
const SIGNUP_TTL_S = 24 * 3600;

/**
 * A registration was sent from this browser (the form, or `send code` again): the link in its
 * letter may sign the person in here. A day, the letter's own life.
 */
export function markSignupStart(jar: CookieJar = browserJar): void {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) return;
  jar.write(`${SIGNUP}=${hex(c.getRandomValues(new Uint8Array(16)))}; ${attributes(SIGNUP_TTL_S)}`);
}

/** Whether this browser sent a registration whose letter may sign in here. */
export function signupStarted(jar: CookieJar = browserJar): boolean {
  return MARK.test(readCookie(jar, SIGNUP));
}

/** The letter signed the person in: the mark is spent. */
export function clearSignupStart(jar: CookieJar = browserJar): void {
  jar.write(`${SIGNUP}=; ${attributes(0)}`);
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
 * Go spend a hand-off code another call issued (an invite accepted, the console entering a team):
 * `hs` is the hand-shake whose challenge that call carried.
 */
export function goToHandoff(slug: string, code: string, hs: Handshake | null, from = ''): void {
  goToUrl(handoffUrl(slug, code, hs, '', from));
}
