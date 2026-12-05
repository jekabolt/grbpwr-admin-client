import { describe, expect, it } from 'vitest';

import type { ChainSet, PieceCandidate, PieceFamily, PtMm } from 'lib/pattern-import/types';

import { replacedFill } from '../operator-cut';
import { silentRead } from './silent-inputs';

// Five sizes drawn as nested rectangles 12 mm apart: rank r's line is chain r.
const rect = (r: number): PtMm[] => {
  const d = 12 * r;
  return [
    { x: -d, y: -d },
    { x: 200 + d, y: -d },
    { x: 200 + d, y: 300 + d },
    { x: -d, y: 300 + d },
  ];
};
const RANKS = [0, 1, 2, 3, 4];
const set = {
  chains: RANKS.map((r) => ({ id: r, pts: rect(r), closed: true, ranges: [] })),
} as unknown as ChainSet;
const wm = { mode: 'multi', byRank: RANKS.map((r) => [r]), common: [] } as never;

const cand = (rank: number, outer: PtMm[], extra: Partial<PieceCandidate> = {}) =>
  ({
    rank,
    outcome: 'closed',
    outer,
    walls: [rank],
    areaMm2: 1,
    bbox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    ...extra,
  }) as unknown as PieceCandidate;

// Size 2's fill ran on size 3's line (the guard held it).
const family = (fix: boolean): PieceFamily =>
  ({
    seed: 0,
    candidates: RANKS.map((r) =>
      r === 2 ? cand(2, rect(3), fix ? { operatorCorner: rect(2) } : {}) : cand(r, rect(r)),
    ),
  }) as unknown as PieceFamily;

describe('the grade model judges the cut as written', () => {
  it("a fill on another size's line holds", () => {
    expect(silentRead([family(false)], set, wm).evidence(0, 2)?.hold).toBeTruthy();
  });

  it("the operator's ring on its own line replaces it: no hold", () => {
    expect(silentRead([family(true)], set, wm).evidence(0, 2)?.hold).toBeUndefined();
  });
});

describe("the fill's walls are not the walls of a ring that replaced it", () => {
  it('an operator ring or a derived ring off the fill has none of its walls; the fill itself keeps them', () => {
    expect(replacedFill(cand(2, rect(3), { operatorCorner: rect(2) }))).toBe(true);
    expect(
      replacedFill(cand(2, rect(3), { adjacentGrade: { points: rect(2), from: [1, 3] } } as never)),
    ).toBe(true);
    // accepted as shown: the operator's ring is the fill — its walls are its own
    expect(replacedFill(cand(2, rect(3), { operatorCorner: rect(3) }))).toBe(false);
    expect(replacedFill(cand(2, rect(3)))).toBe(false);
  });
});
