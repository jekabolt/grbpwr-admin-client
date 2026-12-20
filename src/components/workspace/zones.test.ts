import type { AccessLevel, AdminSectionInfo, TeamMember } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';
import { levelsOf, permissionsOf } from './model';
import {
  restoreZone,
  SHARED_SECTIONS,
  teamZones,
  withZone,
  ZONE_SECTIONS,
  zoneGrants,
  zoneOn,
  zonePermissions,
  zoneReads,
  zoneWord,
} from './zones';

const W: AccessLevel = 'ACCESS_LEVEL_WRITE';
const R: AccessLevel = 'ACCESS_LEVEL_READ';
const sec = (keys: readonly string[]): AdminSectionInfo[] =>
  keys.map((key) => ({ key, title: key, description: '' }));

const WORKSHOP = ZONE_SECTIONS.workshop;
const SHOP = ZONE_SECTIONS.shop;
const ALL = sec([
  ...SHARED_SECTIONS,
  'dictionaries',
  ...WORKSHOP,
  ...SHOP,
  'analytics',
  'accounting',
]);
const NO_SHOP = sec([...SHARED_SECTIONS, 'dictionaries', ...WORKSHOP]);

const person = (grants: [string, AccessLevel][], role = 'member', username = 'lena'): TeamMember =>
  ({
    username,
    role,
    permissions: grants.map(([section, access]) => ({ section, access })),
  }) as TeamMember;

const write = (keys: readonly string[]) => keys.map((k) => [k, W] as [string, AccessLevel]);

describe('zones: reading a person', () => {
  it('a team without a shop offers only workshop', () => {
    expect(teamZones(ALL)).toEqual(['workshop', 'shop']);
    expect(teamZones(NO_SHOP)).toEqual(['workshop']);
  });

  it('a zone is on when one of its own sections writes', () => {
    const m = person([...write(SHARED_SECTIONS), ...write(WORKSHOP)]);
    expect(zoneOn(m, 'workshop', ALL)).toBe(true);
    expect(zoneOn(m, 'shop', ALL)).toBe(false);
    expect(zoneWord(m, ALL)).toBe('workshop');
  });

  it('old rights: one write shows on, reading only shows off with read', () => {
    const mixed = person([
      [WORKSHOP[0], W],
      ...WORKSHOP.slice(1).map((k) => [k, R] as [string, AccessLevel]),
    ]);
    expect(zoneOn(mixed, 'workshop', ALL)).toBe(true);
    expect(zoneReads(mixed, 'workshop', ALL)).toBe(false);
    const reader = person([
      [WORKSHOP[0], R],
      ['dictionaries', W],
    ]);
    expect(zoneOn(reader, 'workshop', ALL)).toBe(false);
    expect(zoneReads(reader, 'workshop', ALL)).toBe(true);
    expect(zoneReads(reader, 'shop', ALL)).toBe(false);
    expect(zoneWord(reader, ALL)).toBe('team');
    expect(zoneReads(person([[WORKSHOP[0], R]], 'owner'), 'workshop', ALL)).toBe(false);
  });

  it('the line word: admin, zones, team', () => {
    expect(zoneWord(person([], 'owner'), ALL)).toBe('admin');
    expect(zoneOn(person([], 'owner'), 'shop', ALL)).toBe(true);
    expect(zoneWord(person([...write(WORKSHOP), ...write(SHOP)]), ALL)).toBe('workshop · shop');
    expect(zoneWord(person(write(SHOP)), ALL)).toBe('shop');
    expect(zoneWord(person(write(SHARED_SECTIONS)), ALL)).toBe('team');
  });

  it('a shop grid in a team without a shop does not read as shop', () => {
    expect(zoneWord(person(write(SHOP)), NO_SHOP)).toBe('team');
  });
});

describe('zones: one click', () => {
  it('on writes the whole zone and shared, leaves money alone', () => {
    const m = person([['analytics', R]]);
    const l = withZone(m, 'workshop', true, ALL);
    for (const k of [...WORKSHOP, ...SHARED_SECTIONS, 'dictionaries']) expect(l[k]).toBe('write');
    for (const k of SHOP) expect(l[k]).toBe('none');
    expect(l.analytics).toBe('read');
    expect(l.accounting).toBe('none');
  });

  it('the first click makes an old zone whole, other zones stay as saved', () => {
    const m = person([
      [WORKSHOP[0], R],
      [WORKSHOP[1], W],
      [SHOP[0], R],
    ]);
    const off = levelsOf({ ...m, permissions: zonePermissions(m, 'workshop', false, ALL) }, ALL);
    for (const k of WORKSHOP) expect(off[k]).toBe('none');
    expect(off.dictionaries).toBe('none');
    expect(off[SHOP[0]]).toBe('read');
    const on = levelsOf({ ...m, permissions: zonePermissions(m, 'workshop', true, ALL) }, ALL);
    for (const k of WORKSHOP) expect(on[k]).toBe('write');
  });

  it('dictionaries stay while the other zone is on', () => {
    const m = person([...write(WORKSHOP), ...write(SHOP), ['dictionaries', W]]);
    const after = levelsOf({ ...m, permissions: zonePermissions(m, 'shop', false, ALL) }, ALL);
    expect(after.dictionaries).toBe('write');
    const none = { ...m, permissions: zonePermissions(m, 'shop', false, ALL) };
    const last = levelsOf(
      { ...none, permissions: zonePermissions(none, 'workshop', false, ALL) },
      ALL,
    );
    expect(last.dictionaries).toBe('none');
  });

  it('off drops only that zone', () => {
    const m = person([...write(SHARED_SECTIONS), ...write(WORKSHOP), ...write(SHOP)]);
    const after = { ...m, permissions: zonePermissions(m, 'shop', false, ALL) };
    expect(zoneWord(after, ALL)).toBe('workshop');
    expect(levelsOf(after, ALL).tasks).toBe('write');
  });

  it('never grants a section the team does not offer', () => {
    const p = zonePermissions(person([]), 'workshop', true, NO_SHOP);
    const offered = new Set(NO_SHOP.map((s) => s.key));
    expect(p.every((g) => offered.has(g.section))).toBe(true);
    expect(zonePermissions(person([]), 'shop', true, NO_SHOP)).toEqual(
      permissionsOf(withZone(person([]), 'shop', false, NO_SHOP)),
    );
  });
});

describe('zones: a refused click', () => {
  it('puts back only the zone, keeps a neighbour click', () => {
    const before = person([...write(SHARED_SECTIONS), [WORKSHOP[0], R]]);
    const was = zoneGrants(before, 'workshop');
    // click 1: workshop on (will be refused); click 2: shop on (lands)
    const one = { ...before, permissions: zonePermissions(before, 'workshop', true, ALL) };
    const two = { ...one, permissions: zonePermissions(one, 'shop', true, ALL) };
    const back = { ...two, permissions: restoreZone(two, 'workshop', was) };
    expect(zoneOn(back, 'shop', ALL)).toBe(true);
    expect(zoneOn(back, 'workshop', ALL)).toBe(false);
    expect(levelsOf(back, ALL)[WORKSHOP[0]]).toBe('read');
    expect(levelsOf(back, ALL)[WORKSHOP[1]]).toBe('none');
    expect(levelsOf(back, ALL).dictionaries).toBe('write');
  });
});
