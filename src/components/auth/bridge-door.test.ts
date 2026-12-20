import { beforeEach, describe, expect, it, vi } from 'vitest';

const issue = vi.fn();
const go = vi.fn();
vi.mock('api/api', () => ({
  authService: { IssueRootSignInCode: issue },
  authServiceWith: vi.fn(),
}));
vi.mock('lib/host', async (orig) => ({
  ...(await orig<typeof import('lib/host')>()),
  goToUrl: go,
  rootUrl: (p: string) => `https://root.test${p}`,
  currentHost: () => ({ kind: 'team', slug: 'acc-switch-a', base: 'beta.lekalo.studio' }),
}));
vi.mock('./handshake', async (orig) => ({
  ...(await orig<typeof import('./handshake')>()),
  startHandshake: async () => ({ id: '0123456789abcdef', challenge: 'c'.repeat(43) }),
}));

const { openTeams } = await import('./bridge');

const fragment = (url: string) => new URLSearchParams(url.slice(url.indexOf('#') + 1));

describe('the header doors over the bridge', () => {
  beforeEach(() => {
    issue.mockReset();
    go.mockReset();
  });

  it('opens the root page with the code, the hand-shake and the new team or the card next', async () => {
    issue.mockResolvedValue({ code: 'c0de' });
    for (const next of ['/new', '/invite/north-atelier']) {
      go.mockReset();
      await openTeams(next);
      const url = String(go.mock.calls[0][0]);
      expect(url.startsWith('https://root.test/auth/oauth#')).toBe(true);
      const h = fragment(url);
      expect([h.get('code'), h.get('next'), h.get('from'), h.get('hs')]).toEqual([
        'c0de',
        next,
        'acc-switch-a',
        '0123456789abcdef',
      ]);
    }
  });

  it('drops a next outside the two, and follows the plain link when the bridge refuses', async () => {
    issue.mockResolvedValue({ code: 'c0de' });
    await openTeams('//evil.example/new');
    expect(fragment(String(go.mock.calls[0][0])).get('next')).toBeNull();
    // no next, no way back to carry
    expect(fragment(String(go.mock.calls[0][0])).get('from')).toBeNull();
    go.mockReset();
    issue.mockRejectedValue(new Error('full_sign_in'));
    await openTeams('/new');
    expect(go).toHaveBeenCalledWith('https://root.test/new');
    go.mockReset();
    await openTeams();
    expect(String(go.mock.calls[0][0])).toBe('https://root.test/login');
  });
});
