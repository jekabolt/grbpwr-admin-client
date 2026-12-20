import { beforeEach, describe, expect, it } from 'vitest';

import { envName } from 'lib/auth-cookie';
import { resolveHost } from 'lib/host';

import {
  clearSignupStart,
  cookieDomain,
  type CookieJar,
  dropProviderStart,
  handoffTarget,
  handoffVerifier,
  isNoCookies,
  isSignupEmail,
  markSignupStart,
  requireHandshake,
  resetTaken,
  signupEmail,
  startHandshake,
  startProviderHandshake,
  takeHandshake,
  takeProviderStart,
  validChallenge,
  validVerifier,
  withHandshake,
} from './handshake';

/** A cookie jar that keeps name=value and honours Max-Age=0, like document.cookie does. */
function fakeJar(): CookieJar & { writes: string[] } {
  const kept = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    read: () => [...kept].map(([k, v]) => `${k}=${v}`).join('; '),
    write: (cookie) => {
      writes.push(cookie);
      const [pair, ...attrs] = cookie.split(';').map((s) => s.trim());
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      if (attrs.includes('Max-Age=0')) kept.delete(name);
      else kept.set(name, pair.slice(at + 1));
    },
  };
}

async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const host = (base: string) => ({ kind: 'team' as const, base, slug: 'acc-switch-a' });

describe('the hand-shake of a one-time code', () => {
  it('starts one: a cookie with the verifier, the challenge is its sha256', async () => {
    const jar = fakeJar();
    const hs = await startHandshake(jar);
    expect(hs).not.toBeNull();
    expect(hs!.id).toMatch(/^[0-9a-f]{16}$/);
    expect(hs!.challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(jar.writes[0]).toContain(`lk_hs_${hs!.id}=`);
    expect(jar.writes[0]).toContain('Max-Age=60');
    expect(jar.writes[0]).toContain('SameSite=Lax');
    const verifier = takeHandshake(hs!.id, jar);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await sha256hex(verifier)).toBe(hs!.challenge);
  });

  it('is spent once: the cookie is deleted, a second page load finds nothing', async () => {
    const jar = fakeJar();
    const hs = (await startHandshake(jar))!;
    const first = takeHandshake(hs.id, jar);
    expect(first).not.toBe('');
    expect(jar.read()).not.toContain(`lk_hs_${hs.id}`);
    // the same page asking again (React re-runs) gets the same answer
    expect(takeHandshake(hs.id, jar)).toBe(first);
  });

  it('break the lock: a link with a hand-shake this browser never started is not spent', () => {
    const jar = fakeJar();
    expect(takeHandshake('0123456789abcdef', jar)).toBe('');
    // a planted cookie value of the wrong shape is no verifier either
    jar.write('lk_hs_fedcba9876543210=short; Path=/');
    expect(takeHandshake('fedcba9876543210', jar)).toBe('');
    // an id that is not ours cannot reach another cookie
    expect(takeHandshake('authToken', jar)).toBe('');
    expect(takeHandshake('', jar)).toBe('');
  });

  it('a browser that cannot keep the cookie starts none', async () => {
    const jar: CookieJar = { read: () => '', write: () => undefined };
    expect(await startHandshake(jar)).toBeNull();
  });

  it('puts the cookie on the base domain so every host reads it', () => {
    expect(cookieDomain(host('beta.lekalo.studio'), 'acc-switch-a.beta.lekalo.studio', false)).toBe(
      'beta.lekalo.studio',
    );
    expect(cookieDomain(host('beta.lekalo.studio'), 'beta.lekalo.studio', false)).toBe(
      'beta.lekalo.studio',
    );
    expect(cookieDomain(host('lekalo.localhost'), 'grbpwr.lekalo.localhost', false)).toBe(
      'lekalo.localhost',
    );
    // one origin pretending to be a host, a bare name, a foreign host: no domain
    expect(cookieDomain(host('beta.lekalo.studio'), 'localhost', true)).toBe('');
    expect(cookieDomain(host('localhost'), 'localhost', false)).toBe('');
    expect(cookieDomain(host('beta.lekalo.studio'), 'evil.example', false)).toBe('');
    expect(cookieDomain(host('beta.lekalo.studio'), 'xbeta.lekalo.studio', false)).toBe('');
  });

  it('names the hand-shake in the fragment, never the verifier', () => {
    const hs = { id: '0123456789abcdef', challenge: 'c'.repeat(64) };
    expect(withHandshake('https://a.b/auth#code=x', hs)).toBe(
      'https://a.b/auth#code=x&hs=0123456789abcdef',
    );
    expect(withHandshake('https://a.b/auth', hs)).toBe('https://a.b/auth#hs=0123456789abcdef');
    expect(withHandshake('https://a.b/auth#', hs)).toBe('https://a.b/auth#hs=0123456789abcdef');
    expect(withHandshake('https://a.b/auth#code=x', null)).toBe('https://a.b/auth#code=x');
  });
});

describe('a team host spending a hand-off', () => {
  const take = (id: string) => (id === 'ours' ? 'v'.repeat(43) : '');

  it('spends a code only with the verifier of its own hand-shake', () => {
    expect(handoffVerifier({ code: 'c', hs: 'ours', from: '' }, take, false)).toBe('v'.repeat(43));
  });

  it('break the lock: a code from someone else is not spent', () => {
    // no hand-shake named at all: the old link, or an attacker's own code
    expect(handoffVerifier({ code: 'c', hs: '', from: '' }, take, false)).toBe('');
    // a hand-shake this browser did not start
    expect(handoffVerifier({ code: 'c', hs: 'theirs', from: '' }, take, false)).toBe('');
    expect(handoffVerifier({ code: '', hs: 'ours', from: '' }, take, false)).toBe('');
  });

  it("break the lock: after this host's log out the root's silent answer is not spent", () => {
    expect(handoffVerifier({ code: 'c', hs: 'ours', from: 'enter' }, take, true)).toBe('');
    // a person who chose a team in the root's list after the log out is let in
    expect(handoffVerifier({ code: 'c', hs: 'ours', from: '' }, take, true)).toBe('v'.repeat(43));
  });
});

describe('a provider sign-in started in this browser', () => {
  beforeEach(() => resetTaken());

  it('starts a ten-minute hand-shake named by the mark; the return takes its verifier once', async () => {
    const jar = fakeJar();
    const hs = await startProviderHandshake(jar);
    expect(hs).not.toBeNull();
    const mark = jar.writes.find((w) => /^lk_pv_[a-z0-9_]+=/.test(w)) ?? '';
    expect(mark).toContain(`=${hs!.id};`);
    expect(mark).toContain('Max-Age=600');
    expect(jar.writes.find((w) => w.startsWith(`lk_hs_${hs!.id}=`))).toContain('Max-Age=600');
    const verifier = takeProviderStart(jar);
    expect(await sha256hex(verifier)).toBe(hs!.challenge);
    expect(jar.read()).not.toMatch(/lk_pv_|lk_hs_/);
    // the same page asking again gets the same answer; the next page load finds nothing
    expect(takeProviderStart(jar)).toBe(verifier);
    resetTaken();
    expect(takeProviderStart(jar)).toBe('');
  });

  it('break the lock: a return this browser never started has no verifier', () => {
    const jar = fakeJar();
    expect(takeProviderStart(jar)).toBe('');
    resetTaken();
    // a planted mark of the wrong shape, or one whose hand-shake is gone, is no mark either
    jar.write('lk_pv_x=1; Path=/');
    expect(takeProviderStart(jar)).toBe('');
  });

  it('a new start drops the attempt before it', async () => {
    const jar = fakeJar();
    const first = await startProviderHandshake(jar);
    const second = await startProviderHandshake(jar);
    expect(jar.read()).not.toContain(`lk_hs_${first!.id}=`);
    expect(jar.read()).toContain(`lk_hs_${second!.id}=`);
    dropProviderStart(jar);
    expect(jar.read()).not.toMatch(/lk_pv_|lk_hs_/);
  });

  it('cookies off: no hand-shake, and requireHandshake refuses before any call', async () => {
    const off: CookieJar = { read: () => '', write: () => undefined };
    expect(await startProviderHandshake(off)).toBeNull();
    await expect(requireHandshake(off)).rejects.toSatisfy(isNoCookies);
  });
});

describe('a registration sent from this browser', () => {
  it('keeps the email it registered for a day, until a confirmation signs in', () => {
    const jar = fakeJar();
    expect(signupEmail(jar)).toBe('');
    markSignupStart(' Ann@Studio.com ', jar);
    expect(jar.writes[0]).toMatch(/^lk_su_[a-z0-9_]+=ann%40studio\.com; /);
    expect(jar.writes[0]).toContain('Max-Age=86400');
    expect(signupEmail(jar)).toBe('ann@studio.com');
    expect(isSignupEmail('ANN@studio.com', signupEmail(jar))).toBe(true);
    clearSignupStart(jar);
    expect(signupEmail(jar)).toBe('');
  });

  it("break the lock: another account's link does not match the mark", () => {
    const jar = fakeJar();
    markSignupStart('ann@studio.com', jar);
    expect(isSignupEmail('boris@studio.com', signupEmail(jar))).toBe(false);
    expect(isSignupEmail('', signupEmail(jar))).toBe(false);
    expect(isSignupEmail('ann@studio.com', '')).toBe(false);
  });
});

describe('the marks of one contour', () => {
  it('beta and prod read different cookies, though prod reaches beta', () => {
    expect(envName('lk_su', 'beta.lekalo.studio')).toBe('lk_su_beta_lekalo_studio');
    expect(envName('lk_su', 'lekalo.studio')).toBe('lk_su_lekalo_studio');
    expect(envName('lk_so', '')).toBe('lk_so_local');
  });
});

describe("the server's shapes", () => {
  it('a challenge is 64 lowercase hex, a verifier 43–128 of the PKCE set', () => {
    expect(validChallenge('a'.repeat(64))).toBe(true);
    expect(validChallenge('A'.repeat(64))).toBe(false);
    expect(validChallenge('a'.repeat(63))).toBe(false);
    expect(validChallenge(undefined)).toBe(false);
    expect(validVerifier('v'.repeat(43))).toBe(true);
    expect(validVerifier('v-._~'.repeat(25) + 'abc')).toBe(true);
    expect(validVerifier('v'.repeat(42))).toBe(false);
    expect(validVerifier('v'.repeat(129))).toBe(false);
    expect(validVerifier('v'.repeat(42) + '!')).toBe(false);
    expect(validVerifier('')).toBe(false);
  });
});

describe('handoffTarget', () => {
  const BASE = 'beta.lekalo.studio';
  const h = resolveHost(`ostra.${BASE}`, BASE, '');
  const hs = { id: 'h1', challenge: 'c' };
  it('refuses a slug that is not one team address, whatever the answer', () => {
    for (const slug of ['', 'a/b', 'a.b', 'me@evil', 'evil.example/x', 'A', '-x'])
      expect(() =>
        handoffTarget(slug, { code: 'K', url: `https://${BASE}/` }, hs, { host: h }),
      ).toThrow('no team');
  });
  it('spends a code on the team page with the hand-shake', () => {
    const url = handoffTarget('vela', { code: 'K' }, hs, { host: h });
    expect(url.startsWith(`https://vela.${BASE}/auth`)).toBe(true);
    expect(url).toContain('code=K');
    expect(url).toContain('hs=h1');
  });
  it("follows the server's address only on this contour, else the team's own", () => {
    expect(handoffTarget('vela', { url: `https://vela.${BASE}/main` }, hs, { host: h })).toBe(
      `https://vela.${BASE}/main`,
    );
    for (const url of [
      'https://evil.example/x',
      `http://vela.${BASE}/`,
      `//evil.example/`,
      'https://vela.lekalo.studio/',
      '',
    ])
      expect(handoffTarget('vela', { url }, hs, { host: h })).toBe(`https://vela.${BASE}/`);
  });
});
