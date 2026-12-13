import { expect, it, vi } from 'vitest';
import type { ShirtFixture } from './fixture';
import type { ShirtPlacement } from './simulation';
import { placeSheetGarment } from './sheet-sleeves';

vi.mock('components/managers/lekalo/vendor/lib/cloth/domain/sleeve-prewrap-v1', () => ({
  fitSleevePrewrapArmAxisV1: () => ({
    rootM: [0, 0, 0],
    directionM: [0, -1, 0],
    maximumRadiusM: 0.045,
  }),
}));

const ids = ['a', 'b', 'c', 'd'];
const ranges = ids.map((pieceId, i) => ({ pieceId, vertexOffset: i * 4, vertexCount: 4 }));
const marks = new Map(ids.map((id, i) => [id, { side: 'left', back: i % 2 === 1, inner: i >= 2 }]));
const line = (pieceId: string, right: boolean) => {
  const x = right ? 80 : -80;
  return {
    pieceId,
    fitSewingSamples: [
      { x, y: right ? 40 : 0 },
      { x, y: -300 },
    ],
  };
};
const seams = [0, 2].flatMap((i) =>
  [true, false].map((right) => ({
    sideA: line(ids[i]!, right),
    sideB: line(ids[i + 1]!, !right),
  })),
);
const initial = ids.map((pieceId) => ({
  pieceId,
  sourceOriginM: [0, 0, 0],
  translationM: [0, 0, 0],
  rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
})) as ShirtPlacement[];
const flat = ids.flatMap(() => [-80, 0, 80, 40, 80, -300, -80, -300]);
const faces = ranges.flatMap(
  ({ vertexOffset: n }) =>
    [
      [n, n + 1, n + 2],
      [n + 2, n + 3, n],
    ] as const,
);
function start(placement = initial, sewn = seams, sleeves = marks) {
  const fixture = { sheetLayers: { sleeves }, seams: sewn } as unknown as ShirtFixture;
  const points = new Float32Array(ids.length * 4 * 4).fill(1);
  const groups = placeSheetGarment(
    fixture,
    placement,
    initial,
    ranges,
    new Float32Array(),
    new Uint32Array(3),
    flat,
    points,
    faces,
  );
  return { points, groups };
}

it('starts the lining inside the shell and leaves the fourth coordinate alone', () => {
  const { points: p, groups } = start();
  expect(groups).toEqual([
    {
      inner: ['c', 'd'],
      outer: ['a', 'b'],
      axisM: [
        [0, 0, 0],
        [0, -0.34, 0],
      ],
    },
  ]);
  const radius = (i: number) => Math.hypot(p[i * 4]!, p[i * 4 + 2]!);
  for (let i = 0; i < 8; i++) {
    expect(radius(i + 8)).toBeGreaterThan(0.045);
    expect(radius(i)).toBeGreaterThan(radius(i + 8));
    expect(radius(i)).toBeLessThan(1);
  }
  expect(p.filter((_, i) => i % 4 === 3).every((x) => x === 1)).toBe(true);
});

it('wraps a single shell without requesting a lining contact', () => {
  const shell = new Map([...marks].filter(([, mark]) => !mark.inner));
  const { groups, points } = start(initial, seams.slice(0, 2), shell);
  expect(groups).toEqual([]);
  expect(points[0]).not.toBe(1);
});

it('preserves a hand placement or an incomplete sleeve as a unit', () => {
  const placements = initial.map((p, i) => (i ? p : { ...p, translationM: [0, 0, 0.1] as const }));
  for (const { points, groups } of [start(placements), start(initial, seams.slice(1))]) {
    expect(points.every((x) => x === 1)).toBe(true);
    expect(groups).toEqual([]);
  }
});
