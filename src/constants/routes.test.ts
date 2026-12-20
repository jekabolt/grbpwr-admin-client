import { matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { RESERVED_SLUGS } from './reserved-slugs.generated';
import {
  classifyPathname,
  GRANDFATHERED_WORKSPACES,
  GLOBAL_DEV_ROUTES,
  GLOBAL_ROUTE_MANIFEST,
  isWorkspaceSlug,
  LEGACY_PROTECTED_REDIRECTS,
  ROUTES,
} from './routes';

describe('classifyPathname', () => {
  it.each([
    ['/', { kind: 'global', matched: true }],
    ['/login', { kind: 'global', matched: true }],
    ['/login/', { kind: 'global', matched: true }],
    ['/login/x', { kind: 'global', matched: false }],
    ['/signup/', { kind: 'global', matched: true }],
    ['/admin', { kind: 'global', matched: false }],
    ['/admin/users', { kind: 'global', matched: false }],
    ['/teams/a', { kind: 'global', matched: false }],
    ['/workspace/x', { kind: 'global', matched: false }],
    ['/new', { kind: 'global', matched: true }],
    ['/p/abc', { kind: 'global', matched: true }],
    ['/ab', { kind: 'global', matched: false }],
    ['/Bad_Slug/x', { kind: 'global', matched: false }],
    ['/grbpwr/main', { kind: 'workspace', slug: 'grbpwr', pathname: '/main', rest: '/main' }],
    ['/grbpwr', { kind: 'workspace', slug: 'grbpwr', pathname: '/', rest: '/' }],
    ['/grbpwr/', { kind: 'workspace', slug: 'grbpwr', pathname: '/', rest: '/' }],
    ['/acme-co/login', { kind: 'workspace', slug: 'acme-co', pathname: '/login', rest: '/login' }],
    [
      '/acme-co/tasks?x=1',
      { kind: 'workspace', slug: 'acme-co', pathname: '/tasks', rest: '/tasks?x=1' },
    ],
  ] as const)('classifies %s', (pathname, want) => {
    expect(classifyPathname(pathname)).toEqual(want);
  });

  it('keeps every concrete dev route global', () => {
    for (const pathname of Object.values(GLOBAL_DEV_ROUTES)) {
      expect(classifyPathname(pathname)).toEqual({ kind: 'global', matched: true });
    }
  });
});

describe('global route collisions', () => {
  it('reserves every slug-shaped global and static first segment', () => {
    const staticFirstSegments = ['assets', 'api', 'src', 'media-proxy'];
    const firstSegments = [
      ...GLOBAL_ROUTE_MANIFEST.map((route) => route.split('/')[1]),
      ...staticFirstSegments,
    ];
    const missing = [...new Set(firstSegments)]
      .filter(isWorkspaceSlug)
      .filter((segment) => !RESERVED_SLUGS.includes(segment))
      .sort();
    expect(missing, `Missing RESERVED_SLUGS entries: ${missing.join(', ')}`).toEqual([]);
  });

  it('keeps grandfathered workspaces out of the global manifest', () => {
    const firstSegments = GLOBAL_ROUTE_MANIFEST.map((route) => route.split('/')[1]);
    const collisions = GRANDFATHERED_WORKSPACES.filter((slug) => firstSegments.includes(slug));
    expect(collisions, `Grandfathered global routes: ${collisions.join(', ')}`).toEqual([]);
  });
});

describe('protected legacy routes', () => {
  it('matches /library inside the protected route tree and redirects to files', () => {
    const children = LEGACY_PROTECTED_REDIRECTS.map(({ from }) => ({ path: from }));
    expect(matchRoutes([{ path: '/', children }], '/library')).not.toBeNull();
    expect(LEGACY_PROTECTED_REDIRECTS).toContainEqual({
      from: ROUTES.library,
      to: ROUTES.files,
    });
  });
});
