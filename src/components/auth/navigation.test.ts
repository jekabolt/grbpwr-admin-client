import { afterEach, expect, it, vi } from 'vitest';
import type { TeamRef } from 'api/proto-http/auth';
import { destination, cancelPath, lastTeam, newWorkspacePath, rememberLastTeam } from './last-team';
import { rememberRootNext, takeRootNext } from './root-next';
import { readFileSync } from 'node:fs';

const team = (slug: string, ready = true, awaitingApproval = false) =>
  ({ slug, ready, awaitingApproval }) as TeamRef;
afterEach(() => vi.unstubAllGlobals());

it('prefers creation, then the only workspace or last open membership', () => {
  const a = team('studio-a'),
    b = team('studio-b');
  expect(destination([a], '', 'absent')).toBe('studio-a');
  expect(destination([a, b], '', 'studio-b')).toBe('studio-b');
  expect(destination([a, b], '', 'absent')).toBe('');
  expect(destination([a, b], 'studio-b', 'studio-a')).toBe('studio-b');
  expect(destination([a, team('studio-b', false)], 'studio-b', 'studio-a')).toBe('');
  expect(destination([team('studio-b', true, true)], '', '')).toBe('');
});

it('counts only workspaces that can be opened and keeps a pending creation visible', () => {
  const ready = team('studio-a');
  const preparing = team('studio-b', false);
  const review = team('studio-c', false, true);
  expect(destination([ready, preparing, review], '', 'studio-c')).toBe('studio-a');
  expect(destination([ready, review], 'studio-c', 'studio-a')).toBe('');
  expect(destination([preparing, review], '', 'studio-b')).toBe('');
  expect(destination([ready, team('studio-d'), review], '', 'studio-c')).toBe('');
  expect(destination([team('login')], '', 'login')).toBe('');
  expect(destination([], '', 'studio-a')).toBe('');
});

it('cancels to the exact workspace path and refuses off-site and account returns', () => {
  vi.stubGlobal('window', {
    location: { pathname: '/studio-a/tasks', search: '?x=1', hash: '#today' },
  });
  expect(cancelPath(newWorkspacePath().slice(4))).toBe('/studio-a/tasks?x=1#today');
  for (const from of [
    'https://outside.invalid',
    '//outside.invalid',
    '/login',
    '/new',
    '/\\outside.invalid',
  ])
    expect(cancelPath('?' + new URLSearchParams({ from }))).toBe('/');
});

it('stores a workspace locally and consumes a safe, short-lived next once per tab', () => {
  const m = new Map<string, string>();
  const store = {
    getItem: (k: string) => m.get(k),
    setItem: (k: string, v: string) => m.set(k, v),
    removeItem: (k: string) => m.delete(k),
  };
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('sessionStorage', store);
  rememberLastTeam('studio-a');
  rememberLastTeam('login');
  expect(lastTeam()).toBe('studio-a');
  rememberRootNext('/studio-a/me', 1);
  expect(takeRootNext(2)).toBe('/studio-a/me');
  expect(takeRootNext(2)).toBe('');
  rememberRootNext('/new', 1);
  expect(takeRootNext(700000)).toBe('');
  rememberRootNext('/\\outside.invalid');
  expect(takeRootNext()).toBe('');
});

it('never gives cross-workspace destinations to the in-page router', () => {
  for (const name of [
    'auth/teams',
    'auth/root-app',
    'auth/join',
    'auth/join-invited',
    'auth/join-link',
    'shell/team-switch',
    'shell/layout',
  ]) {
    const source = readFileSync('src/components/' + name + '.tsx', 'utf8');
    expect(source).not.toMatch(
      /(?:navigate\(|to=\{)\s*(?:takeRootNext|workspacePath|teamUrl|rootUrl|newWorkspacePath|cancelPath|[^,)]*\.slug)/,
    );
    if (name.startsWith('shell/'))
      expect(source).not.toMatch(/(?:navigate\(|to=)['"]\/(?:new|invite|login)/);
  }
});
