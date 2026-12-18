import { Path64, Point64 } from 'clipper2-js';
import { describe, expect, it } from 'vitest';

import type { PtMm } from 'lib/pattern-import/types';

import outline from './__fixtures__/near-collinear-edge-outline.json';
import {
  loopWithoutRetraces,
  offsetContour,
  parallelDeviation,
  retryInwardSeam,
  MAX_DEVIATION_MM,
} from './offset';

const pts = (a: readonly (readonly number[])[]): PtMm[] => a.map(([x, y]) => ({ x, y }));
const path = (a: readonly (readonly number[])[]): Path64 => {
  const p = new Path64();
  for (const [x, y] of a) p.push(new Point64(x, y));
  return p;
};
/** Vertices the loop leaves and comes back to exactly (out-and-back on the same line). */
const retraces = (r: readonly PtMm[]) =>
  r.filter((_, i) => {
    const a = r[(i - 1 + r.length) % r.length];
    const c = r[(i + 1) % r.length];
    return a.x === c.x && a.y === c.y;
  }).length;

/**
 * A straight side drawn as many vertices, every third one 20 nm off the line, meeting a slanted
 * side at a corner: the shape the inward offset used to leave zero-width needles on.
 */
function straightEdgeCorner(step: number, turnDeg: number): PtMm[] {
  const out: PtMm[] = [];
  for (let y = 0, i = 0; y <= 40; y += step, i++) out.push({ x: 60 + (i % 3 === 1 ? 2e-5 : 0), y });
  out.push({ x: 0, y: 40 });
  const t = Math.PI / 2 - (turnDeg * Math.PI) / 180;
  out.push({ x: 0, y: -(60 / Math.cos(t)) * Math.sin(t) });
  return out;
}

describe('offset result: exact out-and-back needles', () => {
  it('a straight edge of near-collinear vertices meeting a corner leaves no needle', () => {
    for (const step of [0.43, 0.48])
      for (const turn of [60, 72, 80]) {
        const r = offsetContour(straightEdgeCorner(step, turn), -9.5);
        expect(retraces(r.pts)).toBe(0);
        expect(r.report.maxDeviationMm).toBeLessThanOrEqual(0.2);
        expect(r.report.ok).toBe(true);
      }
  });

  it('a drawn outline with such an edge offsets inward 9.5 mm without the block', () => {
    const src = pts(outline);
    const r = offsetContour(src, -9.5);
    expect(retraces(r.pts)).toBe(0);
    expect(r.report.maxDeviationMm).toBeLessThanOrEqual(0.2);
    expect(r.report.reason).toBeUndefined();
    expect(r.report.ok).toBe(true);
  });

  it('leaves the outward offset of the same outline as it was', () => {
    // the vertex count and deviation of this offset before the cleanup existed
    const r = offsetContour(pts(outline), 9.5);
    expect(r.pts.length).toBe(5585);
    expect(r.report.maxDeviationMm).toBeCloseTo(0.010190472, 8);
    expect(r.report.ok).toBe(true);
  });

  it('removes only an exact return, in integer units: a needle 1 µm wide is kept', () => {
    const exact = loopWithoutRetraces(
      path([
        [0, 0],
        [100000, 0],
        [100000, 50000],
        [110000, 50000],
        [100000, 50000],
        [100000, 100000],
        [0, 100000],
      ]),
    );
    expect(exact.some((p) => p.x > 100)).toBe(false);
    const wide = loopWithoutRetraces(
      path([
        [0, 0],
        [100000, 0],
        [100000, 50000],
        [110000, 50000],
        [100000, 50001],
        [100000, 100000],
        [0, 100000],
      ]),
    );
    expect(wide.some((p) => p.x === 110)).toBe(true);
    // …and the deviation check still reads that needle as millimetres off the parallel
    const src = pts([
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ]);
    expect(parallelDeviation(wide, src, -10)).toBeGreaterThan(0.2);
  });

  it('a notch with two sides is not a needle', () => {
    const notch = loopWithoutRetraces(
      path([
        [0, 0],
        [100000, 0],
        [100000, 49000],
        [95000, 50000],
        [100000, 51000],
        [100000, 100000],
        [0, 100000],
      ]),
    );
    expect(notch.some((p) => p.x === 95)).toBe(true);
  });

  it('real failures still block, with the same reasons', () => {
    const bay = pts([
      [0, 0],
      [30, 0],
      [30, 28],
      [33, 28],
      [33, 0],
      [80, 0],
      [80, 60],
      [0, 60],
    ]);
    expect(offsetContour(bay, 10).report.reason ?? '').toMatch(/convex hull/);
    const tab = pts([
      [0, 0],
      [80, 0],
      [80, 60],
      [42, 60],
      [42, 80],
      [39, 80],
      [39, 60],
      [0, 60],
    ]);
    expect(offsetContour(tab, -9.5).report.reason ?? '').toMatch(/convex hull/);
    const dumbbell = pts([
      [0, 0],
      [40, 0],
      [40, 18],
      [60, 18],
      [60, 0],
      [100, 0],
      [100, 40],
      [60, 40],
      [60, 22],
      [40, 22],
      [40, 40],
      [0, 40],
    ]);
    expect(offsetContour(dumbbell, -9.5).report.reason ?? '').toMatch(/2 loops/);
    const crossing = pts([
      [0, 0],
      [60, 40],
      [60, 0],
      [0, 40],
    ]);
    expect(offsetContour(crossing, -3).report.ok).toBe(false);
  });

  it('reports where the largest deviation is', () => {
    const src = pts([
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
    ]);
    const r = offsetContour(src, -10);
    if (r.report.maxDeviationMm > 0) expect(r.report.worstAt).toBeDefined();
    else expect(r.report.worstAt).toBeUndefined();
  });
});

describe('retrying a derived seam on the writer geometry', () => {
  const dense = straightEdgeCorner(0.5, 65);
  const original = offsetContour(dense, -10);
  // Supply an already failed offset to isolate the retry from the clipping library.
  const failed = {
    ...original,
    pts: dense,
    report: { ...original.report, ok: false, onlyDeviation: true as const, maxDeviationMm: 10 },
  };
  it('recomputes the inward seam and measures against the full, unchanged cut', () => {
    const saved = structuredClone(dense);
    const retry = retryInwardSeam(dense, -10, failed);
    expect(retry.report.ok).toBe(true);
    expect(retry.report.maxDeviationMm).toBe(parallelDeviation(retry.pts, dense, -10));
    expect(retry.report.maxDeviationMm).toBeLessThanOrEqual(MAX_DEVIATION_MM);
    expect(dense).toEqual(saved);
    expect(retry.pts).not.toEqual(failed.pts);
  });
  it('keeps valid offsets and never repairs a cut, split or self-intersecting seam this way', () => {
    expect(retryInwardSeam(dense, -10, original)).toBe(original);
    expect(retryInwardSeam(dense, 10, failed)).toBe(failed);
    for (const extra of [{ loops: 2 }, { selfIntersects: true }, { onlyDeviation: undefined }]) {
      const blocked = { ...failed, report: { ...failed.report, ...extra } };
      expect(retryInwardSeam(dense, -10, blocked)).toBe(blocked);
    }
  });
});
