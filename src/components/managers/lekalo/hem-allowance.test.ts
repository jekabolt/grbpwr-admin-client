import { expect, it } from 'vitest';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtEdgeFinish } from './edge-finishing';
import { finishesOnStations, freeHemEdges, projectHemmedAllowance } from './hem-allowance';
import type { AllowanceProfile } from './seam-allowance';
/** A trouser leg narrowing to a hem 200 mm wide. */
const outline = [
  { x: 0, y: 400 },
  { x: 40, y: 0 },
  { x: 240, y: 0 },
  { x: 280, y: 400 },
];
const ids = ['waist-side', 'hem-side', 'hem-inner', 'waist-inner'];
const ring = outline.map((pointMm, i) => ({ vertexId: ids[i]!, pointMm }));
const profile: AllowanceProfile = {
  defaultMm: 12,
  edges: [
    { from: 'waist-side', to: 'hem-side', mm: 10 },
    { from: 'hem-inner', to: 'waist-inner', mm: 10 },
  ],
  corners: [],
};
const hem = (kind: ShirtEdgeFinish['kind'], widthMm: number, foldIn3d?: true): ShirtEdgeFinish => ({
  from: 'hem-side',
  to: 'hem-inner',
  kind,
  widthMm,
  foldIn3d,
});
const at = (cut: readonly { x: number; y: number }[], y: number) => {
  const xs = cut.flatMap((a, i) => {
    const b = cut[(i + 1) % cut.length]!;
    return (a.y - y) * (b.y - y) <= 0 && a.y !== b.y
      ? [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)]
      : [];
  });
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    width: Math.max(...xs) - Math.min(...xs),
  };
};

it('keeps the side widths and adds both turns of the hem below the stitch line', () => {
  const { cut, sewing, folds, hems } = projectHemmedAllowance(ring, profile, [
    hem('double-hem', 15),
  ]);
  expect(sewing).toEqual(outline);
  expect(Math.min(...cut.map(({ y }) => y))).toBeCloseTo(-30, 3);
  expect(Math.max(...cut.map(({ y }) => y))).toBeCloseTo(412, 3);
  expect(distanceToPolyline({ x: 20, y: 200 }, cut, true)).toBeCloseTo(10, 3);
  // Both folds run the whole width of the cloth, side allowances included.
  expect(folds.map(({ pts }) => pts[0]!.y)).toEqual([expect.closeTo(0, 6), expect.closeTo(-15, 6)]);
  expect(Math.abs(folds[0]!.pts[1]!.x - folds[0]!.pts[0]!.x)).toBeCloseTo(at(cut, 0.001).width, 1);
  expect(hems).toEqual([]);
});

it('turns the hem corners back along the leg at every fold', () => {
  const single = projectHemmedAllowance(ring, profile, [hem('single-hem', 30)]).cut;
  for (const depth of [5, 20, 29]) {
    expect(at(single, -depth).left).toBeCloseTo(at(single, depth).left, 2);
    expect(at(single, -depth).right).toBeCloseTo(at(single, depth).right, 2);
  }
  const double = projectHemmedAllowance(ring, profile, [hem('double-hem', 15)]).cut;
  expect(at(double, -10).width).toBeCloseTo(at(double, 10).width, 2);
  expect(at(double, -20).width).toBeCloseTo(at(double, -10).width, 2);
  // A corner the constructor chose stays.
  const square = projectHemmedAllowance(
    ring,
    { ...profile, corners: [{ at: 'hem-side', kind: 'square' }] },
    [hem('single-hem', 30)],
  ).cut;
  expect(at(square, -25).left).not.toBeCloseTo(at(single, -25).left, 1);
});

it('adds an allowance kept beyond a single hem and folds only the hem itself', () => {
  const beside = {
    ...profile,
    edges: [...profile.edges, { from: 'hem-side', to: 'hem-inner', mm: 8 }],
  };
  const { cut, folds, hems } = projectHemmedAllowance(ring, beside, [hem('single-hem', 25, true)]);
  expect(Math.min(...cut.map(({ y }) => y))).toBeCloseTo(-33, 3);
  expect(folds.map(({ pts }) => pts[0]!.y)).toEqual([expect.closeTo(0, 6), expect.closeTo(-25, 6)]);
  expect(hems).toHaveLength(1);
  expect(hems[0]!.cut.map(({ y }) => y)).toEqual([expect.closeTo(-25, 6), expect.closeTo(-25, 6)]);
  // A new hem takes the place of the width the edge had.
  expect(freeHemEdges(ring, beside, [hem('double-hem', 10)])).toEqual(profile);
  expect(freeHemEdges(ring, beside, [hem('overlock-three', 0)])).toBe(beside);
});

it('lays a hem drawn on an imported cut from the stitch line of the sheet', () => {
  const cut = [
    { x: -10, y: 410 },
    { x: 25, y: -40 },
    { x: 140, y: -41 },
    { x: 255, y: -40 },
    { x: 290, y: 410 },
  ].map((pointMm, i) => ({ vertexId: 'cut' + i, pointMm }));
  const stations = ring.map(({ pointMm }, i) => ({ vertexId: 'stitch:' + i, pointMm }));
  const finishes = [1, 2].map((i) => ({
    ...hem('double-hem', 20),
    from: 'cut' + i,
    to: 'cut' + (i + 1),
  }));
  expect(finishes.map(({ from, to }) => [from, to])).toEqual([
    ['cut1', 'cut2'],
    ['cut2', 'cut3'],
  ]);
  const placed = finishesOnStations(cut, stations, finishes);
  expect(placed.map(({ from, to, widthMm }) => [from, to, widthMm])).toEqual([
    ['stitch:1', 'stitch:2', 20],
  ]);
  const backwards = [stations[0]!, stations[3]!, stations[2]!, stations[1]!];
  expect(finishesOnStations(cut, backwards, finishes).map(({ from, to }) => [from, to])).toEqual([
    ['stitch:2', 'stitch:1'],
  ]);
});

it('preserves both adjacent widths when replacing only part of an allowance run', () => {
  const span = { ...profile, edges: [{ from: 'waist-side', to: 'waist-inner', mm: 10 }] };
  expect(freeHemEdges(ring, span, [hem('single-hem', 24)])).toEqual(profile);
  expect(() =>
    finishesOnStations(ring, ring, [hem('single-hem', 20), hem('double-hem', 12)]),
  ).toThrow(/one finish/);
});
