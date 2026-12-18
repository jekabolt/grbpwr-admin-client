// Stage 4 «route through points» on the BACK 46 shape: a hem printed as a dotted (glyph) pen with
// dashes, bowed 3 mm below its chord; the outline cuts the hem along the chord.
import { describe, expect, it } from 'vitest';

import type { PtMm } from '../../types';
import { routePatch, routeThroughMarks } from './route';

// hem from x 0 to 120 bowing down to y −3 at its middle; marks every 4 mm, every third a 2 mm dash
const hemY = (x: number) => -3 * Math.sin((Math.PI * x) / 120);
const hem: PtMm[][] = [];
for (let x = 0; x <= 120; x += 4)
  hem.push(
    x % 12 === 4 && x + 2 <= 120
      ? [
          { x, y: hemY(x) },
          { x: x + 2, y: hemY(x + 2) },
        ]
      : [{ x, y: hemY(x) }],
  );
// the outline: up the right side, across the top, down the left side, and back along the chord
const ring: PtMm[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 200 },
  { x: 0, y: 200 },
];

describe('route through points', () => {
  it('follows the marks from one to the next, never across', () => {
    const r = routeThroughMarks(hem, { x: 0, y: 0 }, { x: 120, y: hemY(120) });
    expect(r).not.toBeNull();
    // every mark of the hem is on the path, in order of x
    expect(r!.path.length).toBe(hem.flat().length);
    expect(r!.path.every((p, i) => !i || p.x > r!.path[i - 1].x)).toBe(true);
    // the longest gap is the glyph spacing (4 mm, 2 mm after a dash), not a cut across
    expect(r!.gapMm).toBeLessThan(4.1);
  });

  it('replaces the chord by the hem through its marks and keeps the rest of the outline', () => {
    const issue = { x: 60, y: 0 };
    const r = routePatch(ring, issue, { x: 0, y: 0 }, { x: 120, y: hemY(120) }, hem);
    if ('error' in r) throw new Error(r.error);
    // the new stretch bows down with the hem: its lowest point is the hem's, 3 mm below the chord
    expect(Math.min(...r.patch.map((p) => p.y))).toBeCloseTo(-3, 1);
    // the other three sides are untouched
    for (const p of ring.slice(1))
      expect(r.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6)).toBe(true);
    expect(r.points.length).toBe(r.patch.length + 2); // the two far corners, no closing repeat
    expect(r.mm).toBeGreaterThan(120);
    expect(r.gapMm).toBeLessThan(4.1);
  });

  it('the same two marks clicked the other way round give the same outline', () => {
    const issue = { x: 60, y: 0 };
    const a = routePatch(ring, issue, { x: 0, y: 0 }, { x: 120, y: hemY(120) }, hem);
    const b = routePatch(ring, issue, { x: 120, y: hemY(120) }, { x: 0, y: 0 }, hem);
    if ('error' in a || 'error' in b) throw new Error('refused');
    expect(b.points.length).toBe(a.points.length);
  });

  it('refuses a mark off the outline: the ends sit where the outline still follows the print', () => {
    const r = routePatch(ring, { x: 60, y: 0 }, { x: 60, y: hemY(60) }, { x: 120, y: 0 }, hem);
    expect(r).toEqual({
      error: 'Choose both marks where the outline still follows the printed stroke.',
    });
  });

  it('refuses a point that is no printed mark of the size', () => {
    expect(routeThroughMarks(hem, { x: 1, y: 0 }, { x: 120, y: 0 })).toBeNull();
  });
});

it('stays on a continuous printed stroke when another line cuts across its bend', () => {
  const stroke = [
    { x: 0, y: 0 },
    { x: 1, y: 2 },
    { x: 2, y: 0 },
  ];
  const crossing = [
    { x: 0.1, y: 0 },
    { x: 1.9, y: 0 },
  ];
  expect(routeThroughMarks([stroke, crossing], stroke[0], stroke[2])?.path).toEqual(stroke);
});
