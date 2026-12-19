import { describe, expect, it } from 'vitest';

import { bridgePath, bridgeUid, keepRootSession, tokenClaims } from './bridge';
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

  it('opens the root page with the code in the fragment, and the root reads it back', () => {
    const path = bridgePath('c0de-_x', '301');
    expect(path.startsWith('/auth/oauth#')).toBe(true);
    expect(path).not.toContain('?');
    const hash = path.slice(path.indexOf('#'));
    expect(parseOAuthFragment(hash)).toEqual({ code: 'c0de-_x' });
    expect(bridgeUid(hash)).toBe('301');
    expect(bridgeUid('#code=x')).toBeNull();
    expect(bridgePath('x', '')).toBe('/auth/oauth#code=x');
  });

  it("keeps the same person's live root session instead of spending the code", () => {
    const live = token({ uid: 301, exp: inSeconds(30 * 24 * 3600) });
    expect(keepRootSession(live, '301', NOW)).toBe(true);
    // another person's session, an ending or ended one, no session, no person named: the code
    expect(keepRootSession(live, '302', NOW)).toBe(false);
    expect(keepRootSession(token({ uid: 301, exp: inSeconds(30) }), '301', NOW)).toBe(false);
    expect(keepRootSession(token({ uid: 301, exp: inSeconds(-1) }), '301', NOW)).toBe(false);
    expect(keepRootSession(null, '301', NOW)).toBe(false);
    expect(keepRootSession(live, null, NOW)).toBe(false);
  });
});
