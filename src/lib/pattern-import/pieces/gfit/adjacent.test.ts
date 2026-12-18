import { describe, it, expect } from 'vitest';
import type { PieceCandidate, PieceFamily } from '../../types';
import { bboxOf, signedArea } from '../geom';
import { adjacentOutline, deriveAdjacent } from './adjacent';

const box = (rank: number) => [
  { x: 0, y: 0 },
  { x: 80 + rank, y: 0 },
  { x: 80 + rank, y: 60 + rank },
  { x: 0, y: 60 + rank },
];
const ranks = Array.from({ length: 10 }, (_, i) => i);
const family = (missing: number[]): PieceFamily => ({
  seed: 0,
  monotone: true,
  candidates: ranks.map((rank): PieceCandidate => {
    const outer = box(rank);
    return {
      rank,
      seed: 0,
      outcome: missing.includes(rank) ? 'leak' : 'closed',
      outer: missing.includes(rank) ? [] : outer,
      bbox: bboxOf(outer),
      areaMm2: Math.abs(signedArea(outer)),
      walls: [],
      inside: [],
      textsInside: [],
      sourceCoverage: 0,
      p95Mm: 0,
      guard: missing.includes(rank) ? undefined : { status: 'ready', issues: [] },
    };
  }),
});
const check = () => {};
const ready = () => ({ status: 'ready' as const, issues: [] });
describe('adjacent size held out and reconstructed', () => {
  it('matches corners regardless of winding and start vertex', () => {
    const a = box(0),
      b = box(2).reverse();
    const ring = adjacentOutline(a, b.slice(2).concat(b.slice(0, 2)));
    expect(Math.abs(signedArea(ring))).toBeCloseTo(81 * 61, 2);
  });
  it('keeps the derived rank separate and requires observed neighbours', () => {
    const f = family([0, 5, 9]);
    const d = deriveAdjacent(f, ranks, ready, check);
    expect(d.candidates.filter((c) => c.adjacentGrade).map((c) => c.rank)).toEqual([5]);
    expect(d.candidates[5].adjacentGrade).toMatchObject({ status: 'derived', from: [4, 6] });
    expect(d.candidates[5].guard?.status).not.toBe('ready');
    expect(d.candidates[5].outer).toEqual([]);
    expect(d.candidates[4]).toBe(f.candidates[4]);
    const borrowed = family([5]);
    borrowed.candidates[4].derived = [{ kind: 'grade-draw', pts: box(4) }];
    expect(deriveAdjacent(borrowed, ranks, ready, check)).toBe(borrowed);
    const again = deriveAdjacent(d, ranks, ready, check);
    expect(again.candidates.filter((c) => c.adjacentGrade).length).toBe(1);
  });
  it('refuses a failed guard, a missing neighbour, too few hidden sizes, or a size reversal', () => {
    expect(
      deriveAdjacent(family([5]), ranks, () => ({ status: 'held', issues: [] }), check)
        .candidates[5].adjacentGrade,
    ).toBeUndefined();
    expect(
      deriveAdjacent(family([5]), [0, 1, 2, 3, 4, undefined, 5, 6, 7, 8, 9], ready, check)
        .candidates[5].adjacentGrade,
    ).toBeUndefined();
    expect(
      deriveAdjacent(family([2, 4, 6, 8]), ranks, ready, check).candidates.some(
        (c) => c.adjacentGrade,
      ),
    ).toBe(false);
    const f = family([5]);
    f.candidates[3].outer = box(0);
    expect(deriveAdjacent(f, ranks, ready, check)).toBe(f);
  });
});
