import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily } from '../types';
import { applyPieceEdits } from './edits';

const sq = (s: number) => [
  { x: 0, y: 0 },
  { x: s, y: 0 },
  { x: s, y: s },
  { x: 0, y: s },
];
const cand = (seed: number, rank: number, closed: boolean): PieceCandidate =>
  ({
    seed,
    rank,
    outcome: closed ? 'closed' : 'leak',
    outer: closed ? sq(100 + rank) : [],
    walls: [],
  }) as unknown as PieceCandidate;
const fam = (seed: number, cs: PieceCandidate[]): PieceFamily =>
  ({ seed, candidates: cs, monotone: true }) as unknown as PieceFamily;
const ctx = { opts: {} } as unknown as Parameters<typeof applyPieceEdits>[2];

describe('merge: a size the join opened says which part kept it open', () => {
  it('a part with no line in a size opens the head there and is named', () => {
    const head = fam(1, [cand(1, 0, true), cand(1, 1, true), cand(1, 2, false)]);
    const part = fam(7, [cand(7, 1, false)]);
    const [m] = applyPieceEdits([head, part], [{ kind: 'merge', seeds: [1, 7] }], ctx);
    expect(m.candidates.map((c) => c.outcome)).toEqual(['leak', 'leak', 'leak']);
    expect(m.candidates.map((c) => c.mergeOpen)).toEqual([
      { part: 7, why: 'no-outline', headClosed: true },
      { part: 7, why: 'no-outline', headClosed: true },
      { part: 7, why: 'no-outline', headClosed: false },
    ]);
  });
});
