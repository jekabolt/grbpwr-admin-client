import { expect, it } from 'vitest';
import { restoreNativeTurns } from './native-turns';

const point = (x: number, y: number) => ({ x, y });
const vertex = point(0, 0);
const points = [point(-10, 2), point(-5, 1), vertex, point(5, 1), point(10, 2)];
const stroke = { points, sizes: ['M'], visibleTurns: [2] };
const ring = [
  points[0],
  points[1],
  point(-2, 0.4),
  point(2, 0.4),
  points[3],
  points[4],
  point(0, 10),
];

it('restores a supported PDF turn across every ring seam in either direction', () => {
  for (const order of [ring, ring.slice().reverse()]) {
    for (let i = 0; i < order.length; i++) {
      const rotated = order.slice(i).concat(order.slice(0, i));
      const result = restoreNativeTurns(rotated, [stroke, stroke], 'M');
      expect(result).toHaveLength(6);
      expect(result).toContainEqual(vertex);
    }
  }
});

it('requires a visible turn, both anchors, and an unambiguous size and route', () => {
  const ambiguous = {
    ...stroke,
    points: points.map((p, i) => (i === 2 ? point(0, 0.5) : p)),
    visibleTurns: [],
  };
  for (const paths of [
    [{ ...stroke, visibleTurns: [] }],
    [{ ...stroke, points: [...points.slice(0, -1), point(11, 2)] }],
    [{ ...stroke, sizes: ['S', 'M'] }],
    [{ ...stroke, sizes: ['S'] }],
    [ambiguous, stroke],
    [stroke, ambiguous],
  ])
    expect(restoreNativeTurns(ring, paths, 'M')).toBe(ring);
});
