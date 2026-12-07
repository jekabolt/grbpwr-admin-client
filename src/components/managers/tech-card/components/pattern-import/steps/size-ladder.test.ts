// b9, 7 Dec: «Sizes of this piece» — each size's state and area, copies and shrinking sizes said.
import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily } from 'lib/pattern-import/types';
import { ladderRows, ladderWarnings } from './size-ladder';

const sq = (s: number) => [
  { x: 0, y: 0 },
  { x: s, y: 0 },
  { x: s, y: s },
  { x: 0, y: s },
];
const c = (rank: number, o: Partial<PieceCandidate>) =>
  ({
    rank,
    seed: 0,
    outcome: 'closed',
    outer: [],
    guard: { status: 'pass', issues: [] },
    ...o,
  }) as unknown as PieceCandidate;
const label = (r: number) => ['72', '76', '80', '84'][r];

describe('the sizes of one piece', () => {
  const fam = {
    seed: 0,
    candidates: [
      c(3, { outer: sq(13) }),
      c(0, { outcome: 'leak' }),
      c(1, { outer: sq(11), guard: { status: 'not-judged', issues: [] } } as never),
      c(2, {
        outer: sq(11),
        operatorCorner: sq(11),
        operatorLine: { foundMm: 0, outlineOf: 1, stretches: [] },
      } as never),
    ],
  } as unknown as PieceFamily;
  const rows = ladderRows(fam, null, label);
  it('smallest first, each with its state in words', () => {
    expect(rows.map((r) => [label(r.rank), r.state, r.how])).toEqual([
      ['72', 'none', 'no line'],
      ['76', 'unchecked', 'read · not checked against the print'],
      ['80', 'built', 'closed by you: the same outline as size 76'],
      ['84', 'read', 'read from the print'],
    ]);
    expect(rows[3].areaMm2).toBe(169);
    expect(rows[0].areaMm2).toBeNull();
  });
  it('a copy is said as a copy; a smaller size after a larger one is said', () => {
    expect(ladderWarnings(rows)).toEqual({ same: [[2, 1]], shrinks: [] });
    const shrinking = ladderRows(
      { seed: 0, candidates: [c(0, { outer: sq(12) }), c(1, { outer: sq(10) })] } as never,
      null,
      label,
    );
    expect(ladderWarnings(shrinking).shrinks).toEqual([[1, 0]]);
  });
  it('only the sizes the file writes', () => {
    expect(ladderRows(fam, new Set([0, 3]), label).map((r) => r.rank)).toEqual([0, 3]);
  });
});
