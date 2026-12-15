import { it, expect } from 'vitest';
import { cellMm, fasteningMeshSizes, meshGroups } from './piece-mesh';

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

it('limits the second pass to selected panels on either end of a fastening', () => {
  const panels = ['a', 'b', 'c'].map((id, i) => ({
    id,
    sourcePieceId: 'cut',
    vertexStart: 3 * i,
    vertexCount: 3,
  }));
  const a = { vertices: [2, 1, 0] };
  const b = { vertices: [6, 7, 8] };
  const scene = { panels, closures: [{ a, b }] };
  const sizes = new Map([
    ['cut', 8],
    ['c', 12],
  ]);
  expect([...fasteningMeshSizes(scene, sizes)]).toEqual([
    ['a', 8],
    ['c', 12],
  ]);
  expect(fasteningMeshSizes(scene, new Map([['b', 8]])).size).toBe(0);
  expect(fasteningMeshSizes({ panels }, sizes).size).toBe(0);
  const invalid = { ...scene, closures: [{ a, b: { vertices: [9, 10, 11] } }] };
  expect(() => fasteningMeshSizes(invalid, sizes)).toThrow('missing fastening panel');
});
