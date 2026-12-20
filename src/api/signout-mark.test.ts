import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CookieJar } from 'lib/auth-cookie';

import { deviceGeneration, markDeviceSignedOut, signedOutSince, stillUnder } from './signout-mark';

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

// the server's issue time; the browser's clock may be anywhere relative to it
const tokenAt = (sec: number) =>
  `h.${btoa(JSON.stringify({ uid: 1, iat: sec, exp: sec + 3600 })).replace(/=+$/, '')}.s`;

describe("this device's log out, seen by its other addresses", () => {
  it('ends the log in another address holds, once', () => {
    const jar = fakeJar();
    const here = fakeStore();
    const there = fakeStore();
    markDeviceSignedOut(jar, here);
    // the address that logged out has seen its own mark
    expect(signedOutSince(tokenAt(1000), jar, here)).toBe(false);
    // the other one still holds a log in: it goes
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(true);
    // seen now: a reload does not end anything again
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(false);
  });

  it('no clock: a log in the server issued «after» by a browser clock behind it still goes', () => {
    const jar = fakeJar();
    markDeviceSignedOut(jar, fakeStore());
    const future = Math.floor(Date.now() / 1000) + 7200;
    expect(signedOutSince(tokenAt(future), jar, fakeStore())).toBe(true);
    expect(signedOutSince('h.e30.s', jar, fakeStore())).toBe(true);
  });

  it('a log in started after the log out is written and stays, whatever the clocks say', () => {
    const jar = fakeJar();
    const there = fakeStore();
    markDeviceSignedOut(jar, fakeStore());
    // the address starts a fresh log in before it looked at the mark (writeAuthToken)
    expect(stillUnder(deviceGeneration(jar), jar, there)).toBe(true);
    expect(signedOutSince(tokenAt(1), jar, there)).toBe(false);
  });

  it('a log in started before a log out is refused when its answer comes back', () => {
    const jar = fakeJar();
    const there = fakeStore();
    const gen = deviceGeneration(jar);
    // another address logs out while the request is on its way (or the token waits on screen)
    markDeviceSignedOut(jar, fakeStore());
    expect(stillUnder(gen, jar, there)).toBe(false);
    // still unseen: the log in this address held before goes too
    expect(signedOutSince(tokenAt(1), jar, there)).toBe(true);
    // a second log out after a first: a log in started between them is refused as well
    const between = deviceGeneration(jar);
    markDeviceSignedOut(jar, fakeStore());
    expect(stillUnder(between, jar, fakeStore())).toBe(false);
  });

  it('every log out is a new generation; no mark ends nothing', () => {
    const jar = fakeJar();
    const store = fakeStore();
    expect(signedOutSince(tokenAt(1000), jar, store)).toBe(false);
    expect(stillUnder('', jar, store)).toBe(true);
    expect(store.get()).toBe(null);
    markDeviceSignedOut(jar, store);
    const first = store.get();
    markDeviceSignedOut(jar, store);
    expect(store.get()).toMatch(/^[0-9a-f]{32}$/);
    expect(store.get()).not.toBe(first);
    // an address that saw the first one only: the second one ends its log in
    const there = fakeStore();
    there.set(first ?? '');
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(true);
  });

  it('no log in to end: the generation still counts as seen', () => {
    const jar = fakeJar();
    const there = fakeStore();
    markDeviceSignedOut(jar, fakeStore());
    expect(signedOutSince(null, jar, there)).toBe(false);
    expect(signedOutSince(tokenAt(1000), jar, there)).toBe(false);
  });

  it('a browser without crypto still marks a new generation each time', () => {
    vi.stubGlobal('crypto', undefined);
    const jar = fakeJar();
    const store = fakeStore();
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      markDeviceSignedOut(jar, store);
      const g = deviceGeneration(jar);
      expect(g).toMatch(/^[0-9a-f]{32}$/);
      seen.add(g);
    }
    expect(seen.size).toBe(50);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
