import { describe, expect, it } from 'vitest';

import { afterVerify, signInHere } from './verify';

const base = { teamSlug: 'fold', handoffCode: '', awaitingApproval: false, rootToken: '' };

describe('afterVerify', () => {
  it('signs in when the answer carries a root token, also while the team waits', () => {
    expect(afterVerify({ ...base, awaitingApproval: true, rootToken: 't' }, '')).toEqual({
      kind: 'signed-in',
      token: 't',
    });
  });

  it('falls back to the waiting address without a token (old server)', () => {
    expect(afterVerify({ ...base, awaitingApproval: true, teamSlug: '' }, 'mono')).toEqual({
      kind: 'awaiting',
      slug: 'mono',
    });
    expect(afterVerify({ ...base, awaitingApproval: true, rootToken: undefined }, '')).toEqual({
      kind: 'awaiting',
      slug: 'fold',
    });
  });

  it('falls back to the team hand-off without a token when the team is ready', () => {
    const r = afterVerify({ ...base, handoffCode: 'c d' }, '');
    expect(r.kind).toBe('handoff');
    expect(r.kind === 'handoff' && r.url).toMatch(/\/\/fold\.[^/]*\/auth#code=c%20d&from=signup$/);
  });
});

/** An unsigned token with these claims (the client never checks a signature). */
function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;
}

describe('signInHere', () => {
  const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
  const exp = Math.floor(NOW / 1000) + 30 * 24 * 3600;
  const anna = token({ uid: 301, exp });
  const annaShort = token({ uid: 301, exp: exp - 3600 });
  const boris = token({ uid: 999, exp });

  it('signs in where the registration started, over nothing or the same person', () => {
    expect(signInHere(null, anna, true, NOW)).toBe('write');
    expect(signInHere(annaShort, anna, true, NOW)).toBe('write');
    expect(signInHere(anna, annaShort, true, NOW)).toBe('keep');
  });

  it('break the lock: a letter opened in another browser only confirms the email', () => {
    expect(signInHere(null, anna, false, NOW)).toBe('no');
    expect(signInHere(boris, anna, false, NOW)).toBe('no');
  });

  it("break the lock: another person's log in is never replaced", () => {
    expect(signInHere(boris, anna, true, NOW)).toBe('no');
    // an old server's answer carries no token: any stored log in blocks it
    expect(signInHere(boris, '', true, NOW)).toBe('no');
    expect(signInHere(null, '', true, NOW)).toBe('write');
  });
});
