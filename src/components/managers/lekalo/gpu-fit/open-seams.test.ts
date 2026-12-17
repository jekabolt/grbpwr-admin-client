import { it, expect } from 'vitest';
import { openSeams } from './open-seams';

it('ranks pairs across operations and lists the furthest station of each incomplete seam', () => {
  const world = Float64Array.of(0, 0, 0, 0.001, 0, 0, 0, 0, 0.002, 0, 0.003, 0.004);
  const report = openSeams(
    world,
    [
      { operation: 10, id: 'one', pairs: [[0, 2]] },
      {
        operation: 20,
        id: 'two',
        pairs: [
          [0, 1],
          [0, 3],
        ],
      },
      { operation: 30, id: 'three', pairs: [[0, 1]] },
    ],
    0.002,
    0.5,
  );
  expect(report.rankMm).toBe(2);
  expect(report.rows).toEqual([
    { id: 'two', operation: 20, station: 2, maxMm: 5, outside: 1, stations: 2 },
    { id: 'one', operation: 10, station: 1, maxMm: 2, outside: 1, stations: 1 },
  ]);
});
it('has no rank for an unsewn panel', () => {
  expect(openSeams(new Float64Array(), [], 0.002, 0.9)).toEqual({
    gapMm: 2,
    share: 0.9,
    rows: [],
    rankMm: undefined,
  });
});
