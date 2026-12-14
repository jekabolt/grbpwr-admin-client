import { expect, it, vi } from 'vitest';
import type { ShirtFixture } from './fixture';
import type { ShirtPlacement } from './simulation';
import { placeSheetGarment } from './sheet-sleeves';
import { sleeveSlideM } from './sheet-sleeve-clearance';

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

it('clears only a real crossing, then tests again for a second obstruction within the allowed slide', () => {
  const cloth = Float32Array.of(0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1);
  const shift = (limit: number, ...xyz: number[]) =>
    sleeveSlideM(
      [0, 0, 1],
      limit,
      0.01,
      cloth,
      [[0, 1, 2]],
      [{ vertexOffset: 0, vertexCount: 3 }],
      Float32Array.from(xyz),
      Uint32Array.from({ length: xyz.length / 3 }, (_, i) => i),
    );
  const blocker = [0.25, 0, -0.5, 0.25, 0.5, -0.5, 0.25, 0.25, 0.125];
  const farther = [0.25, 0, 0.125, 0.25, 0.5, 0.125, 0.25, 0.25, 0.25];
  // The collision test and the final world positions both use Float32.
  expect(Math.fround(shift(1, ...blocker))).toBe(Math.fround(0.135));
  expect(Math.fround(shift(1, ...blocker, ...farther))).toBe(Math.fround(0.26));
  expect(shift(0.2, ...blocker, ...farther)).toBe(0);
  expect(shift(1, ...farther)).toBe(0);
  expect(shift(1, 1, 1, 0, 1, 0.5, 0, 0.5, 1, 0)).toBe(0);
  expect(shift(1, 0.25, 0.25, 0, 0.5, 0.25, 0, 0.25, 0.5, 0)).toBe(0.01);
});

it('slides both plies together along the arm and keeps manual placement untouched', () => {
  const { points: raw } = start();
  const fixture = { sheetLayers: { sleeves: marks }, seams } as unknown as ShirtFixture;
  const move = (placement: ShirtPlacement[]) => {
    const world = new Float32Array(raw.length).fill(1);
    const groups = placeSheetGarment(
      fixture,
      placement,
      initial,
      ranges,
      Float32Array.of(-1, -0.01, -1, 1, -0.01, -1, 0, -0.01, 1),
      Uint32Array.of(0, 1, 2),
      flat,
      world,
      faces,
    );
    return { world, groups };
  };
  const { world, groups } = move(initial);
  const [a, b] = groups[0]!.axisM;
  expect(a[1]).toBeLessThan(-0.01);
  expect(b[1] - a[1]).toBeCloseTo(-0.34, 8);
  for (let i = 0; i < world.length; i++) {
    expect(world[i]! - raw[i]!).toBeCloseTo(i % 4 === 1 ? a[1] : 0, 6);
  }
  const edited = initial.map((p, i) => (i ? p : { ...p, translationM: [0, 0, 0.1] as const }));
  expect(move(edited).world.every((x) => x === 1)).toBe(true);
});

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
