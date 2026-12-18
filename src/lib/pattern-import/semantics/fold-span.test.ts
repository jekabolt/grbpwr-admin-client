import { describe, expect, it } from 'vitest';

import type { PtMm } from 'lib/pattern-import/types';

import front from './__fixtures__/fold-notch-front-outlines.json';
import strap from './__fixtures__/fold-run-strap-outline.json';
import { tryUnfold } from './build';
import { foldEdgeCut, foldEdges, foldShapeIssue, matchFoldEdge, unfold } from './fold';
import { ccw } from './geom';

const pts = (a: readonly (readonly number[])[]): PtMm[] => a.map(([x, y]) => ({ x, y }));
const width = (r: readonly PtMm[]) =>
  Math.max(...r.map((p) => p.x)) - Math.min(...r.map((p) => p.x));

/** A 100 × 200 half folded on its right edge (x = 100), a nick `depth` deep 5 mm from its end. */
function nicked(depth: number): PtMm[] {
  return pts([
    [0, 0],
    [100, 0],
    [100, 194],
    [100 - depth, 195],
    [100, 196],
    [100, 200],
    [0, 200],
  ]);
}
const edge = { a: { x: 100, y: 0 }, b: { x: 100, y: 200 } };

describe('unfold across a known fold edge', () => {
  it('a 1 mm nick 5 mm from the end goes inside: the whole is simple and twice as wide', () => {
    const half = nicked(1);
    const u = unfold(half, edge, undefined, true)!;
    expect(foldShapeIssue(u.pts, u.edge, half)).toBeNull();
    expect(width(u.pts)).toBeCloseTo(2 * width(half), 6);
    expect(u.straightened?.mm).toBeCloseTo(1, 6);
  });

  it('without a known edge the fold is the longest run on the line, as before', () => {
    const u = unfold(nicked(1), edge)!;
    // the run stops at the nick: 194 mm of the 200 mm edge
    expect(Math.hypot(u.edge[1].x - u.edge[0].x, u.edge[1].y - u.edge[0].y)).toBeCloseTo(194, 6);
    expect(u.straightened).toBeUndefined();
  });

  it('a nick up to FOLD_LOOSE_TOL_MM is taken in; deeper is refused with its depth and place', () => {
    const ok = unfold(nicked(2.9), edge, undefined, true)!;
    expect(foldShapeIssue(ok.pts, ok.edge, nicked(2.9))).toBeNull();
    expect(unfold(nicked(3.1), edge, undefined, true)).toBeNull();
    const cut = foldEdgeCut(nicked(3.1), edge)!;
    expect(cut.depthMm).toBeCloseTo(3.1, 6);
    expect(cut.alongMm).toBeCloseTo(195, 6);
    const t = tryUnfold(nicked(3.1), edge, 200, undefined, true);
    expect(t.u).toBeNull();
    expect(t.problem).toMatch(/cut 3\.1 mm deep 195 mm along/);
  });

  it('a 20 mm cut into the fold edge is refused', () => {
    expect(unfold(nicked(20), edge, undefined, true)).toBeNull();
    expect(foldEdgeCut(nicked(20), edge)?.depthMm).toBeCloseTo(20, 6);
  });

  it('drawn outlines with a ~1 mm nick at the end of the fold edge unfold simple', () => {
    const fold = {
      a: { x: front.fold[0][0], y: front.fold[0][1] },
      b: { x: front.fold[1][0], y: front.fold[1][1] },
    };
    for (const [rank, mm] of [
      ['4', 1.649],
      ['8', 0.99],
    ] as const) {
      const half = ccw(pts(front.outlines[rank]));
      const e = matchFoldEdge(foldEdges(half), fold)!;
      const t = tryUnfold(half, e, e.lenMm, undefined, true);
      expect(t.u).not.toBeNull();
      expect(foldShapeIssue(t.u!.pts, t.u!.edge, half)).toBeNull();
      expect(t.u!.straightened?.mm).toBeCloseTo(mm, 3);
    }
  });

  it("a strap running along the fold past its end: the known edge changes nothing, 'run' alone refuses", () => {
    const fold = {
      a: { x: strap.fold[0][0], y: strap.fold[0][1] },
      b: { x: strap.fold[1][0], y: strap.fold[1][1] },
    };
    const half = ccw(pts(strap.outlines['0']));
    const e = matchFoldEdge(foldEdges(half), fold)!;
    const before = unfold(half, e)!;
    const t = tryUnfold(half, e, e.lenMm, undefined, true);
    expect(t.u).toBeNull();
    expect(t.problem).toMatch(/runs 182 mm along the fold line past its end/);
    // only the guess refuses: the unfold itself is there for the operator to take, unchanged
    expect('runOnly' in t && t.runOnly?.pts).toEqual(before.pts);
  });
});

describe('continuation of a selected fold past an interrupted hull edge', () => {
  const part = { a: { x: 100, y: 0 }, b: { x: 100, y: 110 } };
  const half = (depth: number, end: number) =>
    pts([
      [0, 0],
      [100, 0],
      [100, 110],
      [100, 113],
      [100 - depth, 114],
      [100 - depth, end],
      [100, end + 1],
      [100, 400],
      [0, 400],
    ]);
  it('joins the collinear continuation past a short nick and rechecks the full unfold', () => {
    for (const ring of [half(1.3, 115), half(1.3, 115).reverse()]) {
      const { u } = tryUnfold(ring, part, 110, undefined, true);
      expect(u).toBeTruthy();
      expect(Math.abs(u!.edge[1].y - u!.edge[0].y)).toBeCloseTo(400);
      expect(foldShapeIssue(u!.pts, u!.edge, ring)).toBeNull();
    }
  });
  it('keeps deep cuts and long slots blocked, and does not infer a fold without a known edge', () => {
    expect(tryUnfold(half(4, 115), part, 110, undefined, true).u).toBeNull();
    expect(tryUnfold(half(1.3, 180), part, 110, undefined, true).u).toBeNull();
    expect(tryUnfold(half(1.3, 115), part, 110).u).toBeNull();
  });
});
