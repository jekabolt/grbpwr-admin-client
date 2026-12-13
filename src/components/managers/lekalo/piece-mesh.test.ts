import { it, expect } from 'vitest';
import { cellMm, meshGroups } from './piece-mesh';

it('keeps unspecified pieces out and groups explicit sizes in scene order', () => {
  const panels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const sizes = new Map([
    ['d', 12],
    ['a', 12],
    ['c', 35],
  ]);
  expect([...meshGroups(panels, sizes)]).toEqual([
    [12, ['a', 'd']],
    [35, ['c']],
  ]);
  expect(meshGroups(panels, new Map()).size).toBe(0);
});
it('propagates a source piece size to both unfolded sides unless specified directly', () => {
  const panels = [
    { id: 'a', sourcePieceId: 'cut' },
    { id: 'b', sourcePieceId: 'cut' },
  ];
  expect([...meshGroups(panels, new Map([['cut', 9]]))]).toEqual([[9, ['a', 'b']]]);
  expect([
    ...meshGroups(
      panels,
      new Map([
        ['cut', 9],
        ['b', 10],
      ]),
    ),
  ]).toEqual([
    [9, ['a']],
    [10, ['b']],
  ]);
});
it('checks the local remesher range and missing selections', () => {
  expect(() => meshGroups([], new Map([['unknown', 6]]))).toThrow('missing mesh piece');
  for (const edge of [3, 3.5, 100]) expect(cellMm.parse(edge)).toBe(edge);
  for (const edge of [Number.NaN, Infinity, -2, 0, 2.9, 100.1])
    expect(cellMm.safeParse(edge).success).toBe(false);
});
