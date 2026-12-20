import { describe, expect, it } from 'vitest';
import {
  contourUrl,
  hostForPath,
  isTeamSlug,
  knownBase,
  resolveHost,
  rootUrl,
  routingForHost,
  safeNext,
  teamUrl,
  titleForHost,
  workspacePath,
} from './host';

const BASE = 'beta.lekalo.studio';

describe('resolveHost', () => {
  const table: [string, string, string, ReturnType<typeof resolveHost>][] = [
    ['beta.lekalo.studio', BASE, 'grbpwr', { kind: 'root', slug: '', base: BASE }],
    ['BETA.lekalo.studio.', BASE, 'grbpwr', { kind: 'root', slug: '', base: BASE }],
    ['beta.lekalo.studio:4040', BASE, 'grbpwr', { kind: 'root', slug: '', base: BASE }],
    ['console.beta.lekalo.studio', BASE, 'grbpwr', { kind: 'console', slug: '', base: BASE }],
    ['ostra.beta.lekalo.studio', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    [
      'vela-works.beta.lekalo.studio',
      BASE,
      'grbpwr',
      { kind: 'legacy', slug: 'grbpwr', base: BASE },
    ],
    // two labels below the base are not a team
    ['a.b.beta.lekalo.studio', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    ['-x.beta.lekalo.studio', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    // prod root is not the beta base
    ['lekalo.studio', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    ['xbeta.lekalo.studio', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    ['admin.beta.grbpwr.com', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    ['admin.grbpwr.com', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    ['localhost', BASE, 'grbpwr', { kind: 'legacy', slug: 'grbpwr', base: BASE }],
    // no base domain: every host is legacy, today's app
    ['ostra.beta.lekalo.studio', '', '', { kind: 'legacy', slug: '', base: '' }],
    ['admin.beta.grbpwr.com', '', '', { kind: 'legacy', slug: '', base: '' }],
    // prod
    ['lekalo.studio', 'lekalo.studio', 'grbpwr', { kind: 'root', slug: '', base: 'lekalo.studio' }],
    [
      'ostra.lekalo.studio',
      'lekalo.studio',
      'grbpwr',
      { kind: 'legacy', slug: 'grbpwr', base: 'lekalo.studio' },
    ],
    [
      'beta.lekalo.studio',
      'lekalo.studio',
      'grbpwr',
      { kind: 'legacy', slug: 'grbpwr', base: 'lekalo.studio' },
    ],
  ];

  it.each(table)('%s on base %s', (host, base, def, want) => {
    expect(resolveHost(host, base, def)).toEqual(want);
  });
});

describe('knownBase', () => {
  const table: [string, string][] = [
    ['beta.lekalo.studio', 'beta.lekalo.studio'],
    ['ostra.beta.lekalo.studio', 'beta.lekalo.studio'],
    ['console.beta.lekalo.studio', 'beta.lekalo.studio'],
    ['Ostra.Beta.Lekalo.Studio:443', 'beta.lekalo.studio'],
    ['lekalo.studio', 'lekalo.studio'],
    ['ostra.lekalo.studio', 'lekalo.studio'],
    ['xbeta.lekalo.studio', 'lekalo.studio'],
    ['admin.beta.grbpwr.com', ''],
    ['notlekalo.studio', ''],
    ['lekalo-web-beta-oim9q.ondigitalocean.app', ''],
    ['localhost', ''],
  ];

  it.each(table)('%s', (host, want) => {
    expect(knownBase(host)).toBe(want);
  });
});

describe('titleForHost', () => {
  it('uses the lekalo product name on every lekalo host', () => {
    expect(titleForHost(resolveHost(BASE, BASE, ''), 'GRBPWR')).toBe('lekalo');
    expect(titleForHost(hostForPath(resolveHost(BASE, BASE, ''), '/acme/main'), 'GRBPWR')).toBe(
      'lekalo',
    );
  });

  it('keeps the configured title on legacy hosts', () => {
    expect(titleForHost(resolveHost('admin.grbpwr.com', BASE, 'grbpwr'), 'GRBPWR')).toBe('GRBPWR');
  });
});

describe('path workspace', () => {
  const root = resolveHost(BASE, BASE, '');

  const legacyPaths = [
    '/',
    '/main',
    '/tech-cards/12',
    '/settings',
    '/login',
    '/p/abc',
    '/ui-kit',
    '/grbpwr/main',
  ];

  const legacyHosts = [
    ['admin.grbpwr.com', BASE],
    ['admin.beta.grbpwr.com', BASE],
    ['localhost', BASE],
    ['grbpwr-admin-git-one-address.vercel.app', BASE],
    ['beta.lekalo.studio', ''],
  ];

  it.each(
    legacyHosts.flatMap(([hostname, base]) => legacyPaths.map((path) => [hostname, base, path])),
  )('keeps legacy host %s with base %s on the admin tree at %s', (hostname, base, pathname) => {
    const routing = routingForHost(resolveHost(hostname, base, 'grbpwr'), pathname);
    expect(routing).toEqual({
      host: { kind: 'legacy', slug: 'grbpwr', base },
      routeTree: 'admin',
      pathname,
    });
    expect(routing.basename).toBeUndefined();
  });

  it.each([
    ['/', { host: { kind: 'root', slug: '', base: BASE }, routeTree: 'global', pathname: '/' }],
    [
      '/main',
      {
        host: { kind: 'team', slug: 'main', base: BASE },
        routeTree: 'admin',
        basename: '/main',
        pathname: '/',
      },
    ],
    [
      '/tech-cards/12',
      {
        host: { kind: 'team', slug: 'tech-cards', base: BASE },
        routeTree: 'admin',
        basename: '/tech-cards',
        pathname: '/12',
      },
    ],
    [
      '/settings',
      { host: { kind: 'root', slug: '', base: BASE }, routeTree: 'global', pathname: '/settings' },
    ],
    [
      '/login',
      { host: { kind: 'root', slug: '', base: BASE }, routeTree: 'global', pathname: '/login' },
    ],
    [
      '/p/abc',
      { host: { kind: 'root', slug: '', base: BASE }, routeTree: 'global', pathname: '/p/abc' },
    ],
    [
      '/ui-kit',
      { host: { kind: 'root', slug: '', base: BASE }, routeTree: 'global', pathname: '/ui-kit' },
    ],
    [
      '/grbpwr/main',
      {
        host: { kind: 'team', slug: 'grbpwr', base: BASE },
        routeTree: 'admin',
        basename: '/grbpwr',
        pathname: '/main',
      },
    ],
  ] as const)('keeps configured root routing for %s', (pathname, want) => {
    expect(routingForHost(root, pathname)).toEqual(want);
  });

  it('takes workspace identity from the path, including reserved grbpwr', () => {
    expect(hostForPath(root, '/grbpwr/main')).toEqual({
      kind: 'team',
      slug: 'grbpwr',
      base: BASE,
    });
    expect(hostForPath(root, '/acme-co/tasks')).toEqual({
      kind: 'team',
      slug: 'acme-co',
      base: BASE,
    });
    expect(hostForPath(root, '/login')).toEqual(root);
  });

  it('keeps the operator console host-scoped', () => {
    const consoleHost = resolveHost(`console.${BASE}`, BASE, '');
    expect(hostForPath(consoleHost, '/acme-co/tasks')).toEqual(consoleHost);
  });

  it('builds root and workspace URLs on one origin', () => {
    expect(workspacePath('/tasks', 'acme-co')).toBe('/acme-co/tasks');
    expect(workspacePath('tasks?mine=1', 'acme-co')).toBe('/acme-co/tasks?mine=1');
    expect(teamUrl('acme-co', '/tasks', root)).toBe(`https://${BASE}/acme-co/tasks`);
    expect(rootUrl('/login', root)).toBe(`https://${BASE}/login`);
  });

  it('keeps router-bypassing paths unprefixed on a legacy host', () => {
    const legacy = resolveHost('admin.grbpwr.com', BASE, 'grbpwr');
    expect(workspacePath('/tasks', 'grbpwr', legacy)).toBe('/tasks');
  });
});

describe('safeNext', () => {
  it.each([
    ['/main', '/main'],
    ['/tasks/12?tab=files', '/tasks/12?tab=files'],
    ['/files?kind=pictures,video#x', '/files?kind=pictures,video#x'],
    ['/authors', '/authors'],
  ])('keeps the page %s', (path, want) => {
    expect(safeNext(path)).toBe(want);
  });

  it.each([
    [''],
    [null],
    [undefined],
    ['main'],
    ['https://evil.example/'],
    ['//evil.example/x'],
    ['/\\evil.example'],
    ['/a\\b'],
    ['/x\nSet-Cookie'],
    ['/auth'],
    ['/auth#code=1'],
    ['/auth?next=/main'],
    ['/auth/enter'],
    ['/' + 'a'.repeat(2048)],
  ])('refuses %s', (path) => {
    expect(safeNext(path)).toBe('');
  });
});

describe('isTeamSlug', () => {
  it.each(['grbpwr', 'acc-switch-a', 'a12'])('%s is a team address', (s) => {
    expect(isTeamSlug(s)).toBe(true);
  });
  it.each(['', 'a1', '-x', 'x-', 'a--b', 'a.b', 'Ostra', 'a b', 'a'.repeat(41), 'evil.example/x'])(
    '%s is not',
    (s) => {
      expect(isTeamSlug(s)).toBe(false);
    },
  );
});

describe('contourUrl', () => {
  const beta = resolveHost(BASE, BASE, '');
  const prod = resolveHost('lekalo.studio', 'lekalo.studio', '');
  it('keeps https addresses of this contour', () => {
    expect(contourUrl(`https://${BASE}/login`, beta)).toBe(`https://${BASE}/login`);
    expect(contourUrl(`https://${BASE}/ostra/main#x=1`, beta)).toBe(
      `https://${BASE}/ostra/main#x=1`,
    );
  });
  it('refuses everything else', () => {
    for (const url of [
      '',
      null,
      undefined,
      'https://evil.example/x',
      `https://${BASE}.evil.example/`,
      `https://evil${BASE}/`,
      `http://ostra.${BASE}/`,
      `//ostra.${BASE}/`,
      `/ostra`,
      `javascript:alert(1)//${BASE}`,
      `https://a.b.${BASE}/`,
      `https://ostra.${BASE}:8443/`,
      `https://me@ostra.${BASE}/`,
      `https://me:pw@${BASE}/`,
      'not a url',
    ])
      expect(contourUrl(url, beta)).toBe('');
  });
  it('refuses the neighbouring contour', () => {
    expect(contourUrl(`https://${BASE}/`, prod)).toBe('');
    expect(contourUrl(`https://ostra.${BASE}/`, prod)).toBe('');
    expect(contourUrl('https://ostra.lekalo.studio/', beta)).toBe('');
    expect(contourUrl('https://lekalo.studio/ostra/', prod)).toBe('https://lekalo.studio/ostra/');
  });
  it('refuses all without a base', () => {
    expect(contourUrl(`https://${BASE}/`, resolveHost('localhost', '', ''))).toBe('');
  });
});
