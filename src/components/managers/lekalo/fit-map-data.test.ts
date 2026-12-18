import { describe, expect, it } from 'vitest';
import { prepareShirtFitMap } from './fit-map-data';

const vertices = [
  { flat: [0, 0] },
  { flat: [0.1, 0] },
  { flat: [0, 0.1] },
  { flat: [0.1, 0.1] },
] as const;
const fitted = Float32Array.of(0, 0, 4, 0, 0.12, 4, 0, 0, 4.1, 0, 0.12, 4.1);

describe('fitting map samples', () => {
  it('uses the maximum principal stretch on the native 3D triangle', () => {
    const sample = prepareShirtFitMap(vertices, Uint32Array.of(0, 1, 2, 1, 3, 2));
    const { strain } = sample(fitted, undefined);
    expect(strain).toHaveLength(2);
    expect(strain?.[0]).toBeCloseTo(0.2, 5);
    expect(strain?.[1]).toBeCloseTo(0.2, 5);
  });

  it('uses clipped display-face attachments rather than welded vertex indices', () => {
    const sample = prepareShirtFitMap(
      vertices,
      Uint32Array.of(10, 11, 12, 13, 14, 15),
      (offset) => ({
        vertices: [0, 1, 2],
        weights: offset === 0 ? [0.5, 0.3, 0.2] : [0.2, 0.2, 0.6],
      }),
    );
    const { pressurePa, strain } = sample(fitted, [100, 1000, 800, 2000]);
    expect(Array.from(pressurePa!)).toEqual([510, 700]);
    expect(strain?.[0]).toBeCloseTo(0.2, 5);
    expect(strain?.[1]).toBeCloseTo(0.2, 5);
  });

  it('distinguishes no contact from absent, stale or invalid pressure telemetry', () => {
    const sample = prepareShirtFitMap(vertices, Uint32Array.of(0, 1, 2));
    expect(Array.from(sample(fitted, [0, 0, 0, 0]).pressurePa!)).toEqual([0]);
    for (const invalid of [undefined, [0], [1, -1, 1, 1], [1, Infinity, 1, 1]])
      expect(sample(fitted, invalid).pressurePa).toBeUndefined();
  });
});
