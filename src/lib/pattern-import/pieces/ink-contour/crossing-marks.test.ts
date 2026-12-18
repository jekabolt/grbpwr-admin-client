import { describe, expect, it } from 'vitest';
import { crossingRuns, restoreCrossingMarks } from './crossing-marks';

const point = (x: number, y: number) => ({ x, y });
const brush = (y: number) =>
  [[-8, -5, -2], [-9], [-10], [2, 5, 8], [0.8], [-0.8]].map((xs) => xs.map((x) => point(x, y)));
const transverse = [[-7, -5, -3], [-1.6], [-0.6]].map((ys) => ys.map((y) => point(0, y)));
const ops = (series: ReturnType<typeof brush>) => series.map((marks, op) => ({ op, marks }));
const ring = [
  ...Array.from({ length: 81 }, (_, i) => {
    const x = (i - 40) / 4;
    return point(x, Math.abs(x) < 1 ? -0.6 * (1 - Math.abs(x)) : 0);
  }),
  point(10, 12),
  point(-10, 12),
];

describe('crossing of same-size printed rows', () => {
  it('uses the row that follows both flanks through the stray painted tip', () => {
    const runs = crossingRuns(ops([...brush(0), ...transverse]).reverse());
    expect(runs).toHaveLength(1);
    const fixed = restoreCrossingMarks(ring, runs);
    expect(fixed).not.toBe(ring);
    expect(fixed.every((p) => p.y >= 0)).toBe(true);
    expect(fixed).toContainEqual(point(-0.8, 0));
    expect(fixed).toContainEqual(point(0.8, 0));
  });
  it('follows the centres along both confirmed dashes in either ring direction', () => {
    const runs = crossingRuns(ops([...brush(0), ...transverse]));
    const shifted = ring.map((p) =>
      Math.abs(p.x) >= 2 && Math.abs(p.x) <= 8 && p.y === 0 ? point(p.x, 0.18) : p,
    );
    for (const path of [
      shifted,
      shifted.slice().reverse(),
      shifted.slice(30).concat(shifted.slice(0, 30)),
    ]) {
      const fixed = restoreCrossingMarks(path, runs);
      for (const x of [-8, -5, -2, -0.8, 0.8, 2, 5, 8]) expect(fixed).toContainEqual(point(x, 0));
      expect(fixed.some((p) => p.y === 0.18)).toBe(false);
    }
  });
  it('refuses two equally supported continuations through the same clipping group', () => {
    const runs = crossingRuns(
      ops([
        ...brush(0.08),
        [point(30, 20), point(32, 20), point(34, 20)],
        ...brush(-0.08),
        ...transverse,
      ]),
    );
    expect(runs).toHaveLength(2);
    for (const run of runs) expect(restoreCrossingMarks(ring, [run])).not.toBe(ring);
    expect(restoreCrossingMarks(ring, runs)).toBe(ring);
  });
  it('does not count subpaths painted together as independent operations', () => {
    const source = ops([...brush(0), ...transverse]);
    source[5].op = source[4].op;
    expect(crossingRuns(source)).toEqual([]);
  });
  it('requires ordered paint evidence for the transverse tip', () => {
    expect(crossingRuns(ops([...brush(0), transverse[2], transverse[0], transverse[1]]))).toEqual(
      [],
    );
  });
});
