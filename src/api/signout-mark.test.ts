import { describe, expect, it } from 'vitest';

import type { CookieJar } from 'lib/auth-cookie';

import { issuedAtMs, markDeviceSignedOut, signedOutSince } from './signout-mark';

function fakeJar(): CookieJar {
  const kept = new Map<string, string>();
  return {
    read: () => [...kept].map(([k, v]) => `${k}=${v}`).join('; '),
    write: (cookie) => {
      const [pair] = cookie.split(';');
      const at = pair.indexOf('=');
      kept.set(pair.slice(0, at), pair.slice(at + 1));
    },
  };
}

function fakeStore() {
  let v: string | null = null;
  return { get: () => v, set: (n: string) => void (v = n) };
}

const tokenAt = (sec: number) =>
  `h.${btoa(JSON.stringify({ uid: 1, iat: sec, exp: sec + 3600 })).replace(/=+$/, '')}.s`;

describe("this device's log out, seen by its other addresses", () => {
  it('ends a log in issued before the mark, once', () => {
    const jar = fakeJar();
    const here = fakeStore();
    const there = fakeStore();
    markDeviceSignedOut(2_000_000, jar, here);
    // the address that logged out has seen its own mark
    expect(signedOutSince(tokenAt(1000), jar, here)).toBe(false);
    // the other one still holds a log in from before: it goes
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(true);
    // seen now: a reload does not end anything again
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(false);
  });

  it('keeps a log in made after the mark', () => {
    const jar = fakeJar();
    markDeviceSignedOut(2_000_000, jar, fakeStore());
    expect(signedOutSince(tokenAt(3000), jar, fakeStore())).toBe(false);
  });

  it('a token without an issue time counts as older; no mark ends nothing', () => {
    const jar = fakeJar();
    expect(signedOutSince('h.e30.s', jar, fakeStore())).toBe(false);
    markDeviceSignedOut(2_000_000, jar, fakeStore());
    expect(issuedAtMs('h.e30.s')).toBe(0);
    expect(signedOutSince('h.e30.s', jar, fakeStore())).toBe(true);
  });

  it('the mark only grows', () => {
    const jar = fakeJar();
    const store = fakeStore();
    markDeviceSignedOut(5000, jar, store);
    markDeviceSignedOut(1000, jar, store);
    expect(Number(store.get())).toBeGreaterThan(5000);
  });
});
