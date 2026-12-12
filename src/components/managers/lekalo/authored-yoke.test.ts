import { describe, expect, it } from 'vitest';
import { pairFacingToYoke, prepareAuthoredYoke, type Point } from './authored-yoke';

const points = (...coordinates: [number, number][]): Point[] =>
  coordinates.map(([x, y]) => ({ x, y }));

describe('authored yoke sewing', () => {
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
