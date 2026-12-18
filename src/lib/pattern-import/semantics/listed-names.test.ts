import { expect, it } from 'vitest';
import { identitiesOf, sizeTokenTest } from '../manifest/identity';
import { listedNames, resolveListedCollisions } from './listed-names';

const sizes = sizeTokenTest(['XS', 'S', 'L', 'XL']);
const titles = new Map([
  ['A', 'FRONT BODICE'],
  ['B', 'FRONT SKIRT'],
  ['C', 'DRAWSTRING CASING'],
  ['D', 'BACK'],
  ['E', 'SLEEVE LOWER'],
  ['F', 'SLEEVE UPPER'],
]);
const labels = Object.fromEntries(
  [...titles].map(([letter, name], id) => [id, letter + ' - ' + name]),
);
it('uses a verified title for an unknown piece and disambiguates repeated dictionary readings before mirroring', () => {
  const names = listedNames(titles, labels, sizes);
  expect(names.get(2)?.code).toBe('DRAWSTRING_CASING');
  expect(names.get(3)).toBeUndefined();
  expect(names.get(4)?.code).toBe('SLEEVE_LOWER');
  expect(names.get(5)?.code).toBe('SLEEVE_UPPER');
  const pair = identitiesOf(names.get(4)!.code, [], 'L');
  expect(pair.map((p) => p.pairOf)).toEqual(['SLEEVE_LOWER_R', 'SLEEVE_LOWER_L']);
});
it('abstains on repeated labels, unverified titles, identical names and size suffixes', () => {
  const list = new Map([
    ['A', 'UPPER PANEL'],
    ['B', 'UPPER PANEL'],
    ['C', 'TUNNEL XL'],
    ['D', 'CHORD'],
  ]);
  expect(
    listedNames(
      list,
      { 0: 'A - UPPER PANEL', 1: 'B - UPPER PANEL', 2: 'C - TUNNEL XL', 3: 'D - OTHER' },
      sizes,
    ).size,
  ).toBe(0);
  expect(listedNames(titles, { 0: labels[2], 1: labels[2] }, sizes).size).toBe(0);
});

it('keeps already distinct identities and updates both references of a conflicting pair', () => {
  const names = listedNames(titles, labels, sizes);
  const piece = (seed: number, identity: string, pairOf: string | null = null) => ({
    seed,
    identity,
    code: 'SL',
    pairOf,
    displayName: labels[seed],
    nameOrigin: 'text' as const,
  });
  const separate = [piece(4, 'SL'), piece(5, 'SL_L', 'SL_R'), piece(5, 'SL_R', 'SL_L')];
  expect(resolveListedCollisions(separate, names).size).toBe(0);
  const pairs = [piece(4, 'SL_L', 'SL_R'), piece(4, 'SL_R', 'SL_L'), ...separate.slice(1)];
  resolveListedCollisions(pairs, names);
  expect(pairs.map((p) => p.identity)).toEqual([
    'SLEEVE_LOWER_L',
    'SLEEVE_LOWER_R',
    'SLEEVE_UPPER_L',
    'SLEEVE_UPPER_R',
  ]);
  expect(pairs.map((p) => p.pairOf)).toEqual([
    pairs[1].identity,
    pairs[0].identity,
    pairs[3].identity,
    pairs[2].identity,
  ]);
  const manual = [piece(4, 'SL'), { ...piece(5, 'SL'), nameOrigin: 'operator' as const }];
  expect(resolveListedCollisions(manual, names).size).toBe(0);
});
