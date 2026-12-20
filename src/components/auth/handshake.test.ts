import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearSignupStart,
  cookieDomain,
  type CookieJar,
  handoffVerifier,
  markProviderStart,
  markSignupStart,
  resetTaken,
  signupStarted,
  startHandshake,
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

  it('marks the start for ten minutes; the return takes the mark once', () => {
    const jar = fakeJar();
    markProviderStart(jar);
    expect(jar.writes[0]).toMatch(/^lk_pv=[0-9a-f]{32}; /);
    expect(jar.writes[0]).toContain('Max-Age=600');
    expect(jar.writes[0]).toContain('SameSite=Lax');
    expect(takeProviderStart(jar)).toBe(true);
    expect(jar.read()).not.toContain('lk_pv');
    // the same page asking again gets the same answer; the next page load finds nothing
    expect(takeProviderStart(jar)).toBe(true);
    resetTaken();
    expect(takeProviderStart(jar)).toBe(false);
  });

  it('break the lock: a return this browser never started is not ours', () => {
    const jar = fakeJar();
    expect(takeProviderStart(jar)).toBe(false);
    resetTaken();
    // a planted mark of the wrong shape is no mark either
    jar.write('lk_pv=1; Path=/');
    expect(takeProviderStart(jar)).toBe(false);
  });
});

describe('a registration sent from this browser', () => {
  it('marks the browser for the letter (a day) until a confirmation signs in', () => {
    const jar = fakeJar();
    expect(signupStarted(jar)).toBe(false);
    markSignupStart(jar);
    expect(jar.writes[0]).toMatch(/^lk_su=[0-9a-f]{32}; /);
    expect(jar.writes[0]).toContain('Max-Age=86400');
    expect(signupStarted(jar)).toBe(true);
    clearSignupStart(jar);
    expect(signupStarted(jar)).toBe(false);
    jar.write('lk_su=yes; Path=/');
    expect(signupStarted(jar)).toBe(false);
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
