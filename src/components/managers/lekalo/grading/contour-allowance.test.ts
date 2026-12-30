import { expect, it } from 'vitest';
import { allowanceOnRun } from './contour-allowance';

const points = (a: number[][]) => a.map(([x, y]) => ({ x, y }));
const sewing = points([
  [10, 10],
  [90, 10],
  [90, 60],
  [10, 60],
]);
const cut = points([
  [50, 0],
  [100, 0],
  [100, 70],
  [0, 70],
  [0, 0],
]).map((pointMm, i) => ({ pointMm, vertexId: String(i) }));

it.each([false, true])(
  'changes only the selected run across the origin, reversed stitching %s',
  (reverse) => {
    const seam = reverse ? [...sewing].reverse() : sewing;
    const edge = allowanceOnRun(cut, seam, { start: '4', end: '1' });
    expect(edge.current).toEqual({ min: 10, max: 10 });
    for (const delta of [2, -1.25]) {
      const change = edge.change(delta);
      expect(change.outline).toEqual(
        points([
          [50, -delta],
          [100, -delta],
          [100, 70],
          [0, 70],
          [0, -delta],
        ]),
      );
      expect(change.result).toEqual({ min: 10 + delta, max: 10 + delta });
      expect(change.move.offsets?.map((o) => o.vertexId)).toEqual(['4', '0', '1']);
    }
    for (const delta of [NaN, Infinity, -10, 0, 0.001, 100])
      expect(() => edge.change(delta)).toThrow();
  },
);

it('rejects a partial line, reversed endpoints and a missing corner', () => {
  for (const start of ['0', '2', 'other'])
    expect(() => allowanceOnRun(cut, sewing, { start, end: '1' })).toThrow(/ends/);
});
