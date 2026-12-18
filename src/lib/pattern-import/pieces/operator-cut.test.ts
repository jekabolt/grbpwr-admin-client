import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PtMm } from '../types';
import { cutOf, unconfirmedBy, unconfirmedStretches } from './operator-cut';

const square: PtMm[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

function candidate(extra: Partial<PieceCandidate> = {}): PieceCandidate {
  return {
    seed: 0,
    rank: 1,
    outer: [],
    walls: [],
    inside: [],
    textsInside: [],
    outcome: 'leak',
    areaMm2: 0,
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    sourceCoverage: 0,
    p95Mm: 0,
    ...extra,
  } as PieceCandidate;
}

const length = (pts: PtMm[]) =>
  pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

describe('operator and derived sizes stay in the cut', () => {
  it('an operator ring becomes the closed outline of the size', () => {
    const c = cutOf(candidate({ operatorCorner: square }))!;
    expect(c.outcome).toBe('closed');
    expect(c.outer).toEqual(square);
    expect(c.areaMm2).toBe(10000);
    expect(unconfirmedBy(c)).toEqual({ by: 'operator' });
  });

  it('a derived ring becomes the outline and names its neighbours', () => {
    const c = cutOf(
      candidate({
        adjacentGrade: { status: 'derived', points: square, from: [0, 2], hidden: 3, worstMm: 1 },
      }),
    )!;
    expect(c.outer).toEqual(square);
    expect(unconfirmedBy(c)).toEqual({ by: 'grade', from: [0, 2] });
  });

  it('a section still under review is no cut; a size read from ink is left as it is', () => {
    const section = { points: square, guard: { status: 'held' as const, issues: [] }, patch: [] };
    expect(cutOf(candidate({ operatorSection: section }))).toBeUndefined();
    const read = candidate({ outer: square, outcome: 'closed' });
    expect(cutOf(read)).toBe(read);
    expect(unconfirmedStretches(read)).toEqual([]);
  });

  it('an accepted outline marks only around the warnings, following the ring', () => {
    const c = candidate({
      operatorCorner: square,
      operatorAccepted: {
        key: 'k',
        guard: { status: 'held', issues: [{ kind: 'corner_miss', at: { x: 101, y: -1 } }] },
      },
    });
    const [around] = unconfirmedStretches(c);
    // 5 mm either way round the corner at (100, 0), the corner itself kept
    expect(length(around)).toBeCloseTo(10, 6);
    expect(around).toContainEqual({ x: 100, y: 0 });
    expect(unconfirmedStretches(c)).toHaveLength(1);
  });

  it('a warning at the ring seam takes the stretch across it', () => {
    const c = candidate({
      operatorCorner: square,
      operatorAccepted: {
        key: 'k',
        guard: { status: 'held', issues: [{ kind: 'jog', at: square[0] }] },
      },
    });
    const [around] = unconfirmedStretches(c);
    expect(length(around)).toBeCloseTo(10, 6);
    expect(around[0]).toEqual({ x: 0, y: 5 });
    expect(around.at(-1)).toEqual({ x: 5, y: 0 });
  });

  it('a corner edit marks the stretches the operator rebuilt', () => {
    const patch = [
      { x: 90, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 10 },
    ];
    const c = candidate({ operatorCorner: square, operatorPatches: [patch] });
    expect(unconfirmedStretches(c)).toEqual([patch]);
  });
});
