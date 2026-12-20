import { describe, expect, it, vi } from 'vitest';

import {
  bridgePath,
  isFullSignIn,
  isLimitedRoot,
  keptRoot,
  listOwnTeams,
  markLimitedRoot,
  openOwnTeam,
  rememberRootNext,
  takeRootNext,
  tokenClaims,
} from './bridge';
import type { CookieJar } from './handshake';
import { parseOAuthFragment } from './oauth';

/** A cookie jar that keeps name=value and honours Max-Age=0, like document.cookie does. */
function fakeJar(): CookieJar {
  const kept = new Map<string, string>();
  return {
    read: () => [...kept].map(([k, v]) => `${k}=${v}`).join('; '),
    write: (cookie) => {
      const [pair, ...attrs] = cookie.split(';').map((s) => s.trim());
      const at = pair.indexOf('=');
      if (attrs.includes('Max-Age=0')) kept.delete(pair.slice(0, at));
      else kept.set(pair.slice(0, at), pair.slice(at + 1));
    },
  };
}

async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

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

describe("the list under a team host's name", () => {
  const TEAMS = [
    { slug: 'acc-switch-a', name: 'acc switch a', ready: true },
    { slug: 'acc-switch-b', name: 'acc switch b', ready: true },
  ];

  it("trades a code bound to this page for the person's teams, and leaves no cookie behind", async () => {
    const jar = fakeJar();
    const asked: { challenge?: string }[] = [];
    const spent: { code?: string; verifier?: string }[] = [];
    const api = {
      IssueRootSignInCode: vi.fn(async (r: { challenge?: string }) => {
        asked.push(r);
        return { code: 'c0de' };
      }),
      ExchangeSignInCode: vi.fn(async (r: { code?: string; verifier?: string }) => {
        spent.push(r);
        return { token: 'root-token', teams: TEAMS };
      }),
    };
    const listed: Record<string, string>[] = [];
    const INVITES = [{ slug: 'acc-switch-c', name: 'acc switch c', logoUrl: '' }];
    const withRoot = (headers: Record<string, string>) => {
      listed.push(headers);
      return { ListMyTeams: async () => ({ invites: [...INVITES, { slug: '' }] }) } as never;
    };
    const own = await listOwnTeams(api as never, jar, withRoot);
    expect(own).toEqual({ teams: TEAMS, invites: INVITES, root: 'root-token' });
    expect(listed[0]['Grpc-Metadata-Authorization']).toBe('Bearer root-token');
    expect(asked[0].challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(spent[0].code).toBe('c0de');
    expect(await sha256hex(spent[0].verifier!)).toBe(asked[0].challenge);
    expect(jar.read()).toBe('');
  });

  it('refuses when the server gives no code or no session', async () => {
    const noCode = {
      IssueRootSignInCode: async () => ({ code: '' }),
      ExchangeSignInCode: vi.fn(),
    };
    await expect(listOwnTeams(noCode as never, fakeJar())).rejects.toThrow();
    expect(noCode.ExchangeSignInCode).not.toHaveBeenCalled();
    const noToken = {
      IssueRootSignInCode: async () => ({ code: 'c0de' }),
      ExchangeSignInCode: async () => ({ token: '', teams: TEAMS }),
    };
    await expect(listOwnTeams(noToken as never, fakeJar())).rejects.toThrow();
  });

  it('keeps the teams when the invites cannot be read (a server without them)', async () => {
    const api = {
      IssueRootSignInCode: async () => ({ code: 'c0de' }),
      ExchangeSignInCode: async () => ({ token: 'root-token', teams: TEAMS }),
    };
    const old = () =>
      ({
        ListMyTeams: async () => {
          throw new Error('404');
        },
      }) as never;
    expect(await listOwnTeams(api as never, fakeJar(), old)).toEqual({
      teams: TEAMS,
      invites: [],
      root: 'root-token',
    });
    const noField = () => ({ ListMyTeams: async () => ({ teams: TEAMS }) }) as never;
    expect((await listOwnTeams(api as never, fakeJar(), noField)).invites).toEqual([]);
  });

  it('asks the hand-off with the root it holds and a hand-shake of its own', async () => {
    const sent: Record<string, string>[] = [];
    const asked: { teamSlug?: string; challenge?: string }[] = [];
    const withRoot = (headers: Record<string, string>) => {
      sent.push(headers);
      return {
        IssueHandoff: async (r: { teamSlug?: string; challenge?: string }) => {
          asked.push(r);
          return { code: 'h4nd', url: '' };
        },
      };
    };
    const url = await openOwnTeam('root-token', 'acc-switch-b', withRoot as never, fakeJar());
    expect(sent).toEqual([{ 'Grpc-Metadata-Authorization': 'Bearer root-token' }]);
    expect(asked[0].teamSlug).toBe('acc-switch-b');
    expect(asked[0].challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(url).toContain('acc-switch-b');
    expect(url).toContain('h4nd');
    expect(url).toMatch(/[#&]hs=[0-9a-f]{16}/);
  });

  it("never follows a server's address off this contour: the team's own instead", async () => {
    const withRoot = () => ({
      IssueHandoff: async () => ({ code: '', url: 'https://x.example/' }),
    });
    const url = await openOwnTeam('r', 'acc-switch-b', withRoot as never, fakeJar());
    expect(url).not.toContain('x.example');
    expect(url.startsWith('https://acc-switch-b.')).toBe(true);
  });
  it('refuses a slug that is not one team address: no address is built from it', async () => {
    let asked = 0;
    const withRoot = () => ({
      IssueHandoff: async () => {
        asked += 1;
        return { code: 'K', url: '' };
      },
    });
    for (const slug of ['', 'a/b', 'a.b', 'me@evil'])
      await expect(openOwnTeam('r', slug, withRoot as never, fakeJar())).rejects.toThrow('no team');
    expect(asked).toBe(4);
  });
});
