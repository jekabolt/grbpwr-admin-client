import { describe, expect, it } from 'vitest';
import { nearest, pairFacingToYoke, path, prepareAuthoredYoke, type Point } from './authored-yoke';

const points = (...coordinates: [number, number][]): Point[] =>
  coordinates.map(([x, y]) => ({ x, y }));

describe('authored yoke sewing', () => {
  it('preserves projection, arc and first-segment ties on dense closed contours', () => {
    const curve = path(
      Array.from({ length: 400 }, (_, i) => {
        const t = (i * Math.PI) / 200;
        return { x: 70 * Math.cos(t), y: 30 * Math.sin(t * 3) };
      }),
      true,
    );
    for (let i = 0; i < 80; i++) {
      const point = { x: ((i * 43) % 161) - 80, y: ((i * 11) % 81) - 40 };
      const expected = curve.segments
        .map((segment) => nearest(point, { segments: [segment], length: curve.length }))
        .reduce((a, b) => (a.distanceMm <= b.distanceMm ? a : b));
      expect(nearest(point, curve)).toEqual(expected);
    }
    const square = path(points([0, 0], [10, 0], [10, 10], [0, 10]), true);
    expect(nearest({ x: 5, y: 5 }, square).arcMm).toBe(5);
  });

  it('keeps the allowance and one free return with two independently sewn roots', () => {
    const yoke = {
      cutStations: points([0, -10], [50, -10], [100, -10]),
      sewingContour: points([0, 0], [100, 0], [100, 30], [0, 30]),
    };
    const plan = prepareAuthoredYoke({
      yoke,
      back: {
        cutStations: points([0, 50], [30, 50], [60, 50], [90, 50], [120, 50]),
        sewingContour: points([0, 40], [120, 40], [120, 10], [0, 10]),
      },
      backNotches: points([50, 50], [60, 50], [70, 50], [60, 10]),
    });
    expect(plan.pleat.intakeMm).toBeCloseTo(20);
    expect(plan.pleat.excessAfterIntakeMm).toBeCloseTo(0);
    expect(plan.wings[0].at(-1)?.yoke.sewing).toEqual(plan.wings[1][0]?.yoke.sewing);
    expect(plan.wings[0].at(-1)?.back.sewing).toEqual({ x: 50, y: 40 });
    expect(plan.wings[1][0]?.back.sewing).toEqual({ x: 70, y: 40 });
    expect(plan.backing.find(({ sewing }) => sewing.x === 60)?.yoke).toBeNull();
    expect(plan.chainMetrics.weightsM.reduce((a, b) => a + b, 0)).toBeCloseTo(0.1);
    const facing = pairFacingToYoke(
      plan.stitchPairs.map(({ yoke }) => yoke),
      yoke.cutStations,
      yoke.sewingContour,
    );
    expect(facing.pairs).toHaveLength(plan.stitchPairs.length - 1);
    expect(facing.pairs.every(({ yoke, facing }) => yoke.sewing.y === facing.sewing.y)).toBe(true);
  });
});
