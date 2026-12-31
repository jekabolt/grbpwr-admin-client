import { describe, expect, it } from 'vitest';
import { nearbyStations } from './nearby';

const ring = {
  outline: [
    [10, 0],
    [20, 1],
    [100, 1],
    [100, 90],
    [0, 90],
    [0, 10],
    [0, 0],
    [5, 0],
  ].map(([x, y]) => ({ x, y })),
  vertices: ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'A'],
  bindings: new Map(['A', 'B', 'C', 'G', 'H'].map((id) => [id, id])),
};

describe('Choosing nearby grading points on the cut', () => {
  it('measures along the actual edge across the closing vertex in either order', () => {
    const points = nearbyStations(ring, ['C', 'A', 'B']);
    expect(points?.corner).toEqual({ x: 0, y: 0 });
    expect([...points!.distances.keys()]).toEqual(['A', 'B', 'C']);
    expect(points?.distances.get('C')).toBeCloseTo(10 + Math.sqrt(101), 8);
    const reversed = nearbyStations(
      { ...ring, vertices: [...ring.vertices].reverse(), outline: [...ring.outline].reverse() },
      ['A', 'B', 'C'],
    );
    expect(reversed).toEqual(points);
  });
  it('keeps the corner itself and never measures through a corner or missing binding', () => {
    expect(nearbyStations(ring, ['H', 'G'])?.distances.get('H')).toBe(0);
    expect(nearbyStations(ring, ['A', 'G'])).toBeUndefined();
    expect(nearbyStations(ring, ['A', 'unknown'])).toBeUndefined();
    expect(nearbyStations(ring, ['A'])).toBeUndefined();
  });
});
