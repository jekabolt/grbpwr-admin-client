import { describe, expect, it } from 'vitest';

import { legacyRedirectTarget, type LegacyLocationLike } from './legacy-redirect';

const BASES = ['beta.lekalo.studio', 'lekalo.studio'] as const;

function location(value: string): LegacyLocationLike {
  return new URL(value);
}

function at(hostname: string, pathname = '/'): LegacyLocationLike {
  return { hostname, pathname, search: '', hash: '' };
}

describe('legacyRedirectTarget', () => {
  const memberCases: [string, string][] = [
    [
      'https://grbpwr.beta.lekalo.studio/main?a=1#x',
      'https://beta.lekalo.studio/grbpwr/main?a=1#x',
    ],
    ['https://needle.beta.lekalo.studio/', 'https://beta.lekalo.studio/needle/'],
    ['https://grbpwr.lekalo.studio/main?a=1#x', 'https://lekalo.studio/grbpwr/main?a=1#x'],
    ['https://needle.lekalo.studio/', 'https://lekalo.studio/needle/'],
    [
      'https://needle.beta.lekalo.studio/print?paper=a4#token=still-public',
      'https://beta.lekalo.studio/needle/print?paper=a4#token=still-public',
    ],
  ];

  it.each(memberCases)('moves member address %s', (from, target) => {
    expect(legacyRedirectTarget(location(from))).toBe(target);
  });

  it('preserves the location fields byte-for-byte', () => {
    const input = {
      hostname: 'grbpwr.beta.lekalo.studio',
      pathname: '/a%2Fb/%2f/javascript:alert(1)',
      search: '?next=%2Fmain&a=1+2',
      hash: '#x=%23%2f',
    };
    expect(legacyRedirectTarget(input)).toBe(
      'https://beta.lekalo.studio/grbpwr/a%2Fb/%2f/javascript:alert(1)?next=%2Fmain&a=1+2#x=%23%2f',
    );
  });

  it.each(BASES)('keeps every public share path global on %s', (base) => {
    for (const route of ['p', 'r', 'f', 'fd']) {
      const input = location(`https://needle.${base}/${route}/t%2F0?q=%2f#page=2`);
      expect(legacyRedirectTarget(input)).toBe(`https://${base}/${route}/t%2F0?q=%2f#page=2`);
    }
  });

  it.each(BASES)('discards dead hand-off credentials on %s', (base) => {
    expect(legacyRedirectTarget(location(`https://grbpwr.${base}/auth#code=dead`))).toBe(
      `https://${base}/grbpwr/`,
    );
    expect(
      legacyRedirectTarget(location(`https://grbpwr.${base}/auth/enter?next=%2Fmain#token=dead`)),
    ).toBe(`https://${base}/grbpwr/?next=%2Fmain`);
  });

  it('accepts DNS case, a numeric port, and one trailing dot', () => {
    expect(legacyRedirectTarget(location('http://GRBPWR.BETA.LEKALO.STUDIO:4040/Main?A=1#X'))).toBe(
      'https://beta.lekalo.studio/grbpwr/Main?A=1#X',
    );
    expect(legacyRedirectTarget(at('Needle.Beta.Lekalo.Studio.:4040', '/main'))).toBe(
      'https://beta.lekalo.studio/needle/main',
    );
  });

  it.each(['https://xn--bcher-kva.beta.lekalo.studio/', 'https://B\u00dcCHER.beta.lekalo.studio/'])(
    'does not turn an IDN into a workspace slug: %s',
    (url) => {
      expect(legacyRedirectTarget(location(url))).toBeNull();
    },
  );

  it.each(BASES)('leaves infrastructure and storefront hosts on %s alone', (base) => {
    for (const label of ['console', 'api', 'www', 'shop', 'mail', 'smtp', 'backend', 'admin']) {
      expect(legacyRedirectTarget(at(`${label}.${base}`))).toBeNull();
    }
    expect(legacyRedirectTarget(at(`needle.shop.${base}`))).toBeNull();
    expect(legacyRedirectTarget(at(`deep.needle.shop.${base}`))).toBeNull();
  });

  it.each([
    'https://beta.lekalo.studio/main',
    'https://lekalo.studio/grbpwr/main',
    'https://grbpwr.beta.lekalo.studio.evil.com/main',
    'https://evil.com/grbpwr.beta.lekalo.studio/main',
    'https://grbpwr.beta.lekalo.studio@evil.com/main',
    'https://custom.example/main',
    'https://lekalo-web-beta-oim9q.ondigitalocean.app/main',
    'https://preview.vercel.app/main',
    'http://localhost:4040/main',
  ])('leaves new, attacker-shaped, custom, and unknown hosts alone: %s', (url) => {
    expect(legacyRedirectTarget(location(url))).toBeNull();
  });

  it.each([
    at('evil.com/grbpwr.beta.lekalo.studio'),
    at('a.b.beta.lekalo.studio'),
    at('ab.beta.lekalo.studio'),
    at('a--b.beta.lekalo.studio'),
    at('workspace.beta.lekalo.studio'),
    at(`${'a'.repeat(41)}.beta.lekalo.studio`),
    at('-needle.beta.lekalo.studio'),
    at('needle-.beta.lekalo.studio'),
    at(`${'a'.repeat(64)}.beta.lekalo.studio`),
  ])('rejects a malformed hostname or label: $hostname', (input) => {
    expect(legacyRedirectTarget(input)).toBeNull();
  });

  it.each([
    ['/javascript:alert(1)', 'https://beta.lekalo.studio/grbpwr/javascript:alert(1)'],
    ['//evil.com/%2e%2e', 'https://beta.lekalo.studio/grbpwr//evil.com/%2e%2e'],
  ])('never lets the path change the target origin: %s', (pathname, target) => {
    const result = legacyRedirectTarget(at('grbpwr.beta.lekalo.studio', pathname));
    expect(result).toBe(target);
    expect(new URL(result!).origin).toBe('https://beta.lekalo.studio');
  });

  it('never redirects a produced target again', () => {
    const produced = [
      ...memberCases.map(([from]) => legacyRedirectTarget(location(from))),
      ...BASES.flatMap((base) => [
        legacyRedirectTarget(location(`https://needle.${base}/p/token?q=1#x`)),
        legacyRedirectTarget(location(`https://needle.${base}/auth#code=dead`)),
      ]),
    ];

    for (const target of produced) {
      expect(target).not.toBeNull();
      expect(legacyRedirectTarget(location(target!))).toBeNull();
    }
  });
});
