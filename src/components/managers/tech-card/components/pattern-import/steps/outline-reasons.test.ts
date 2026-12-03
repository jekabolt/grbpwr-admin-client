import { describe, expect, it } from 'vitest';
import { outlineLocations } from './outline-reasons';
import type { Fault } from 'lib/pattern-import/pieces/guard/geometry';

const point = (x: number, y: number) => ({ x, y });
const fault = (kind: Fault['kind'], x: number, y: number): Fault => ({ kind, at: point(x, y) });
const ring = [point(0, 0), point(20, 0), point(20, 20), point(0, 20)];

describe('outline review locations', () => {
  it('uses the corner as the edit target for both diagnoses, including across the ring seam', () => {
    const locations = outlineLocations(
      [fault('spur', 0, 0.4), fault('corner_over', 0.4, 0), fault('spur', 20, 20)],
      ring,
    );
    expect(locations).toEqual([
      { issue: 1, indices: [1, 0], label: 'Correct corner' },
      { issue: 2, indices: [2], label: 'sharp turns' },
    ]);
  });
  it('keeps spatially close findings on opposite stretches of a narrow piece separate', () => {
    const thin = [point(0, 0), point(20, 0), point(20, 0.5), point(0, 0.5)];
    expect(
      outlineLocations([fault('corner_over', 10, 0), fault('spur', 10, 0.5)], thin),
    ).toHaveLength(2);
  });
  it('preserves a spur if either of two corners could explain it and preserves unrelated ink findings', () => {
    expect(
      outlineLocations(
        [
          fault('corner_miss', 0.4, 0),
          fault('spur', 0, 0),
          fault('corner_over', 0, 0.4),
          fault('own', 0, 0),
        ],
        ring,
      ),
    ).toHaveLength(4);
  });
});
