import { describe, expect, it } from 'vitest';
import { repairPrintedMitres } from './mitres';

const p = (x: number, y: number) => ({ x, y });
const ring = [p(20, 0), p(20, 20), p(0, 20), p(0, 10), p(0, 5), p(2, 2), p(5, 0), p(10, 0)];
const quads = [
  [p(4, -0.5), p(4, 0.5), p(0.5, 0.5), p(-0.5, -0.5)],
  [p(0.5, 0.5), p(0.5, 4), p(-0.5, 4), p(-0.5, -0.5)],
];
const series = [
  [p(8, 0), p(7, 0), p(6, 0)],
  [p(0, 6), p(0, 7), p(0, 8)],
];
const issues = [{ kind: 'corner_miss' as const, at: p(1, 1) }];

describe('replacing a cut corner on two printed arms', () => {
  it('replaces the delimited arc across the ring seam in either direction', () => {
    for (const points of [ring, [...ring.slice(5), ...ring.slice(0, 5)].reverse()]) {
      const cut = repairPrintedMitres(points, issues, [{ quads, series }]);
      expect(cut).toContainEqual(p(0, 0));
      expect(cut).not.toContainEqual(p(2, 2));
      expect(cut).toContainEqual(p(20, 20));
    }
  });
  it('refuses an absent arm, competing attachments or two supported mask pairs', () => {
    expect(repairPrintedMitres(ring, issues, [{ quads, series: series.slice(1) }])).toBeUndefined();
    const parallel = series[0].map(({ x, y }) => p(x, y + 0.2));
    expect(
      repairPrintedMitres(ring, issues, [{ quads, series: [...series, parallel] }]),
    ).toBeUndefined();
    expect(
      repairPrintedMitres(ring, issues, [
        { quads, series },
        { quads, series },
      ]),
    ).toBeUndefined();
  });
  it('rejects a remaining crossing elsewhere on the outline', () => {
    const crossing = [p(20, 0), p(20, 20), p(12, -2), p(10, 20), ...ring.slice(2)];
    expect(repairPrintedMitres(crossing, issues, [{ quads, series }])).toBeUndefined();
  });
});
