import { describe, expect, it } from 'vitest';
import type { PtMm } from '../../types';
import { signedArea } from '../geom';
import { samples } from '../guard/geometry';
import { prepareContourBuilder } from './build';

const rect = (x: number, y: number): PtMm[] => [
  { x, y },
  { x: x + 60, y },
  { x: x + 60, y: y + 40 },
  { x, y: y + 40 },
];
const ring = rect(0, 0);
const input = [{ size: 'S', outer: ring }];
const check = () => {};
const sides = ring.map((p, i) => ({ sizes: ['S'], points: [p, ring[(i + 1) % 4]] }));

describe('outline from printed size ink', () => {
  it('takes an entire cycle of native paths around this piece, in either path direction', () => {
    const paths = sides.map((s, i) => ({
      ...s,
      points: i % 2 ? s.points.slice().reverse() : s.points,
    }));
    paths.unshift({ sizes: ['S'], points: [...rect(200, 100), { x: 200, y: 100 }] });
    const result = prepareContourBuilder(new Map(), paths, [])(input, check).get('S');
    expect(result?.source).toBe('pdf-path');
    expect(Math.abs(signedArea(result!.points))).toBe(2400);
  });
  it('rejects a native cycle with a 1 mm gap and builds the size from its own marks', () => {
    const paths = sides.map((s, i) =>
      i === 0 ? { ...s, points: [{ x: 1, y: 0 }, s.points[1]] } : s,
    );
    expect(prepareContourBuilder(new Map(), paths, [])(input, check).size).toBe(0);
    const result = prepareContourBuilder(
      new Map([['S', samples(ring, 2, true)]]),
      paths,
      [],
    )(input, check).get('S');
    expect(result?.source).toBe('printed-marks');
    expect(Math.abs(signedArea(result!.points))).toBeCloseTo(2400, 0);
  });
  it('uses the label inside a search box without treating its sides as ink', () => {
    const empty = [{ size: 'S', outer: [] }];
    const box = { minX: -2, minY: -2, maxX: 62, maxY: 42 };
    const centre = { x: 30, y: 20 };
    const build = prepareContourBuilder(new Map([['S', samples(ring, 2, true)]]), [], []);
    expect(build(empty, check, undefined, centre, box).get('S')?.source).toBe('printed-marks');
    expect(build(empty, check, undefined, { x: 300, y: 200 }, box).size).toBe(0);
    expect(
      prepareContourBuilder(new Map(), [], [])(empty, check, undefined, centre, box).size,
    ).toBe(0);
  });
  it('leaves a family without a located detail alone', () => {
    expect(
      prepareContourBuilder(new Map(), sides, [])([{ size: 'S', outer: [] }], check).size,
    ).toBe(0);
  });
});
