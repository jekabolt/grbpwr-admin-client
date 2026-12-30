import { expect, it } from 'vitest';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { hintRuns } from './hint-runs';

it('measures a continuous diagonal across a one-cell offset jog and the ring closure', () => {
  const ring = [
    { x: 5, y: 5 },
    { x: 5.001, y: 5 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 0, y: 0 },
  ];
  for (const points of [ring, [...ring].reverse(), [...ring, ring[0]]]) {
    const runs = hintRuns(points);
    expect(runs).toHaveLength(3);
    const lengths = runs.map((run) => polylineLength(run.points));
    expect(Math.max(...lengths)).toBeCloseTo(polylineLength([ring[4], ...ring.slice(0, 3)]), 9);
    expect(lengths.reduce((sum, n) => sum + n, 0)).toBeCloseTo(
      polylineLength([...ring, ring[0]]),
      9,
    );
  }
});

it('keeps the short bevels of a real corner separate', () => {
  const runs = hintRuns([
    { x: 0, y: 0 },
    { x: 9.95, y: 0 },
    { x: 10, y: 0.05 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ]);
  expect(runs).toHaveLength(5);
  expect(polylineLength(runs[1].points)).toBeCloseTo(Math.SQRT2 * 0.05, 9);
});
