import { describe, expect, it } from 'vitest';
import { acrossOwnMarks } from '../pieces/guard/geometry';
import type { PtMm } from '../types';
import { ownSpans } from './checks';

const pt = (x: number, y: number): PtMm => ({ x, y });
/** A square cut 100 × 100 from the origin. */
const square = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];

describe('acrossOwnMarks', () => {
  it('measures a point in a blank to the segment between the two marks around it', () => {
    const hit = acrossOwnMarks(pt(5, 0.2), [pt(0, 0), pt(8, 0)]);
    expect(hit?.d).toBeCloseTo(0.2, 6);
  });

  it('carries the line past the last mark only close to it and on its line', () => {
    const marks = [pt(0, 0), pt(-6, 0)];
    expect(acrossOwnMarks(pt(2, 0.1), marks)?.d).toBeCloseTo(0.1, 6);
    // 2 mm to the side of the line: the distance to the segment, not to the line
    expect(acrossOwnMarks(pt(2, 2), marks)?.d).toBeGreaterThan(2);
  });

  it('has no span for a lone mark or for marks 14 mm apart', () => {
    expect(acrossOwnMarks(pt(1, 0), [pt(0, 0)])).toBeUndefined();
    expect(acrossOwnMarks(pt(7, 0), [pt(0, 0), pt(14, 0)])).toBeUndefined();
  });
});

describe('ownSpans', () => {
  it('spans a blank of the own dash the cut runs straight through', () => {
    // the bottom side is printed with an 8 mm blank before the corner at (100, 0)
    const print = [
      [pt(0, 0), pt(92, 0)],
      [pt(100, 0), pt(100, 100)],
    ];
    const spans = ownSpans(square, print);
    expect(spans.length).toBeGreaterThan(0);
    expect(spans.every(([a, b]) => Math.abs(a.y) < 1e-6 && Math.abs(b.y) < 1e-6)).toBe(true);
  });

  it('does not span a cut that leaves the print: the far sides stay off', () => {
    const print = [[pt(0, 0), pt(92, 0)]];
    const spans = ownSpans(square, print);
    // only the carry past the last mark along y = 0; nothing along the unprinted sides
    expect(spans.every(([a, b]) => Math.abs(a.y) < 0.5 && Math.abs(b.y) < 0.5)).toBe(true);
    expect(Math.max(...spans.flat().map((p) => p.x))).toBeLessThanOrEqual(92 + 12 + 1e-6);
  });

  it('does not bridge a cut that steps 2 mm off the print between two marks', () => {
    // the print runs straight; the cut makes a 2 mm jog over 6 mm (a step onto a neighbour's mark)
    const print = [
      [pt(0, 0), pt(40, 0)],
      [pt(46, 0), pt(100, 0)],
      [pt(100, 0), pt(100, 100)],
      [pt(100, 100), pt(0, 100)],
      [pt(0, 100), pt(0, 0)],
    ];
    const jog = [
      pt(0, 0),
      pt(40, 0),
      pt(41, 2),
      pt(45, 2),
      pt(46, 0),
      pt(100, 0),
      pt(100, 100),
      pt(0, 100),
    ];
    expect(ownSpans(jog, print)).toEqual([]);
  });
});
