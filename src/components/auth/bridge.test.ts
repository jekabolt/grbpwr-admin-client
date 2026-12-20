import { describe, expect, it, vi } from 'vitest';

import {
  bridgePath,
  isFullSignIn,
  isLimitedRoot,
  keptRoot,
  markLimitedRoot,
  rememberRootNext,
  takeRootNext,
  tokenClaims,
} from './bridge';
import { parseOAuthFragment } from './oauth';

/** An unsigned token with these claims (the client never checks a signature). */
function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;
}

const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const inSeconds = (s: number) => Math.floor(NOW / 1000) + s;

describe('the teams bridge', () => {
  it('reads the person and the expiry of a token', () => {
    expect(tokenClaims(token({ uid: 301, exp: 1_900_000_000 }))).toEqual({
      uid: '301',
      exp: 1_900_000_000,
    });
    expect(tokenClaims(token({ exp: 1_900_000_000 }))).toBeNull();
    expect(tokenClaims(token({ uid: 301 }))).toBeNull();
    expect(tokenClaims('not-a-token')).toBeNull();
    expect(tokenClaims('a.%%%.c')).toBeNull();
    expect(tokenClaims(null)).toBeNull();
  });

  it('opens the root page with the code in the fragment, and nothing about the person', () => {
    const path = bridgePath('c0de-_x');
    expect(path.startsWith('/auth/oauth#')).toBe(true);
    expect(path).not.toContain('?');
    expect(path).not.toContain('uid');
    expect(parseOAuthFragment(path.slice(path.indexOf('#')))).toEqual({ code: 'c0de-_x' });
  });

  it("keeps the same person's longer root session instead of the bridge's hour", () => {
    const month = token({ uid: 301, exp: inSeconds(30 * 24 * 3600) });
    const hour = token({ uid: 301, exp: inSeconds(3600) });
    expect(keptRoot(month, hour, true, NOW)).toBe('same');
    // a shorter or ending stored session, or none: the fresh one
    expect(keptRoot(hour, month, true, NOW)).toBe('fresh');
    expect(keptRoot(token({ uid: 301, exp: inSeconds(30) }), hour, true, NOW)).toBe('fresh');
    expect(keptRoot(token({ uid: 301, exp: inSeconds(-1) }), hour, true, NOW)).toBe('fresh');
    expect(keptRoot(null, hour, true, NOW)).toBe('fresh');
  });

  it("break the lock: a code without this browser's hand-shake never replaces another person", () => {
    const mine = token({ uid: 301, exp: inSeconds(30 * 24 * 3600) });
    const theirs = token({ uid: 999, exp: inSeconds(3600) });
    expect(keptRoot(mine, theirs, false, NOW)).toBe('other');
    // whose a session is comes from the tokens: there is no address field left to lie with
    expect(keptRoot(mine, theirs, true, NOW)).toBe('fresh');
  });

  it('break the lock: the owner is compared before the expiry', () => {
    // another person's ended session still says whose browser this is: an unbound code keeps it
    const endedMine = token({ uid: 301, exp: inSeconds(-1) });
    const theirs = token({ uid: 999, exp: inSeconds(3600) });
    expect(keptRoot(endedMine, theirs, false, NOW)).toBe('other');
    expect(keptRoot(endedMine, theirs, true, NOW)).toBe('fresh');
    // an answer whose owner cannot be read never replaces an unbound browser's session
    expect(keptRoot(endedMine, 'not-a-token', false, NOW)).toBe('other');
    // the same person's ended session: the fresh one
    expect(keptRoot(endedMine, token({ uid: 301, exp: inSeconds(3600) }), false, NOW)).toBe(
      'fresh',
    );
  });

  it("knows the root session that came from a team's teams link", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('sessionStorage', storage);
    try {
      const bridged = token({ uid: 301, exp: inSeconds(3600) });
      const full = token({ uid: 301, exp: inSeconds(30 * 24 * 3600) });
      markLimitedRoot(bridged);
      expect(isLimitedRoot(bridged)).toBe(true);
      expect(isLimitedRoot(full)).toBe(false);
      expect(isLimitedRoot(null)).toBe(false);

      rememberRootNext('/new', NOW);
      expect(takeRootNext(NOW + 1000)).toBe('/new');
      expect(takeRootNext(NOW + 2000)).toBe('');
      rememberRootNext('/new', NOW);
      expect(takeRootNext(NOW + 11 * 60_000)).toBe('');
      rememberRootNext('//evil.example', NOW);
      expect(takeRootNext(NOW)).toBe('');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads the server's word for the site's own log in", () => {
    const refusal = (status: number, message: string) =>
      Object.assign(new Error(message), { status });
    expect(isFullSignIn(refusal(400, 'full_sign_in'))).toBe(true);
    expect(isFullSignIn(refusal(400, 'slug taken'))).toBe(false);
    expect(isFullSignIn(refusal(401, 'full_sign_in'))).toBe(false);
  });
});
