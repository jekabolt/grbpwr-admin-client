import { describe, expect, it } from 'vitest';
import { orderedRuns, restoreOrderedStroke } from './ordered';

const point = (x: number, y: number) => ({ x, y });
const stroke = [point(0, 0.5), point(0, 0), point(0.5, 0)];
const sides = [
  [point(0, 1.5), point(0, 10)],
  [point(1.5, 0), point(10, 0)],
];
const paths = (size: string) => sides.map((points) => ({ sizes: [size], points }));
const layers = new Map([
  ['S', [stroke]],
  ['M', [stroke]],
]);
const ring = [point(0, 10), point(0, 2), point(0.8, 0.8), point(2, 0), point(10, 0), point(10, 10)];

describe('ordered PDF strokes', () => {
  it('resolves a shared stroke only from two unambiguous continuations of one size', () => {
    const runs = orderedRuns([stroke], [...paths('S'), paths('M')[0]], layers);
    expect([...runs.keys()]).toEqual(['S']);
    expect(orderedRuns([stroke], [...paths('S'), ...paths('M')], layers).size).toBe(0);
    expect(orderedRuns([stroke], [paths('S')[0], paths('M')[1]], layers).size).toBe(0);
    expect(orderedRuns([stroke], paths('S'), new Map([['S', [[stroke[0], stroke[2]]]]])).size).toBe(
      0,
    );
  });

  it('does not switch sizes at a stroke shared by eighteen size layers', () => {
    const sizes = Array.from({ length: 18 }, (_, i) => String(i));
    const shared = new Map(sizes.map((size) => [size, [stroke]]));
    for (const target of sizes) {
      // Only the target has both ends. Each other size has a plausible end on one side.
      const branches = sizes.flatMap((size, i) =>
        size === target ? paths(size) : [paths(size)[i % 2]],
      );
      expect([...orderedRuns([stroke], branches, shared).keys()]).toEqual([target]);
      expect([...orderedRuns([stroke], branches.reverse(), shared).keys()]).toEqual([target]);
    }
    expect(orderedRuns([stroke], sizes.flatMap(paths), shared).size).toBe(0);
    expect(
      orderedRuns(
        [stroke],
        sizes.map((size, i) => paths(size)[i % 2]),
        shared,
      ).size,
    ).toBe(0);
  });

  it.each([ring, ring.slice().reverse()].map((points) => ({ points })))(
    'follows the printed vertex in either direction and keeps the remaining arc',
    ({ points }) => {
      const runs = orderedRuns([stroke], paths('S'), layers).get('S')!;
      const restored = restoreOrderedStroke(points, runs, () => {});
      expect(restored).toContainEqual(stroke[1]);
      expect(restored).not.toContainEqual(point(0.8, 0.8));
      for (const p of points.filter((p) => p.x === 10 || p.y === 10)) expect(restored).toContain(p);
      expect(restoreOrderedStroke(restored!, runs, () => {})).toBeUndefined();
    },
  );
});
