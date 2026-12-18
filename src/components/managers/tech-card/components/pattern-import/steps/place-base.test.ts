// Owner, 7 Dec (palto P03_L, size 10, spot 2 of 5): editing requires a visible canvas — the place
// window drew the legend alone. A size the operator closed on a leaked fill has no guard, and the
// editor returned nothing without one.
import { describe, expect, it } from 'vitest';
import type { PieceCandidate } from 'lib/pattern-import/types';

import { placeBase, placeWidthMm } from './corner-review';

const ring = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 50 },
  { x: 0, y: 50 },
];

describe('the place window always has a cut to draw', () => {
  it('an outline the operator closed on a leaked fill, with no guard: drawn, no remarks', () => {
    const c = {
      seed: 3,
      rank: 0,
      outcome: 'leak',
      outer: [],
      operatorCorner: ring,
    } as unknown as PieceCandidate;
    expect(placeBase(c)).toEqual({ points: ring, guard: { status: 'not-judged', issues: [] } });
  });
  it("a fill's own outline keeps its guard; no written outline: nothing to edit", () => {
    const guard = { status: 'held', issues: [] };
    const c = { outcome: 'closed', outer: ring, guard } as unknown as PieceCandidate;
    expect(placeBase(c)?.guard).toBe(guard);
    expect(placeBase({ outcome: 'leak', outer: [] } as unknown as PieceCandidate)).toBeUndefined();
  });
  it('the picture holds the whole gap of the print, wherever the place lies in it', () => {
    expect(placeWidthMm(undefined)).toBe(36);
    // 147.5 mm gap, the place at its very end: 147.5 to the other end + 18 of print beyond it
    expect(placeWidthMm(147.5) / 2).toBe(147.5 + 18);
  });
});
