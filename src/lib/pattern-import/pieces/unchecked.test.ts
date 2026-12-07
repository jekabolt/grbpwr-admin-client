import { describe, expect, it } from 'vitest';
import type { PieceEdit, PieceFamily } from '../types';
import { applyAsDrawn, asDrawnRanks, uncheckedWaiting, waitsUnchecked } from './unchecked';

const cand = (rank: number, status: string, outcome = 'closed') => ({
  rank,
  outcome,
  guard: { status, issues: [] },
});
const fam = (seed: number, ...cs: ReturnType<typeof cand>[]) =>
  ({ seed, candidates: cs.map((c) => ({ ...c, seed })) }) as unknown as PieceFamily;

describe('owner, 7 Dec: an outline nothing checked against the print stops the pieces step', () => {
  const fams = [
    fam(1, cand(0, 'not-judged'), cand(1, 'not-judged'), cand(2, 'ready')),
    fam(2, cand(0, 'not-judged'), cand(1, 'held'), cand(2, 'not-judged', 'leak')),
  ];

  it('waits on the guard status only: closed and not-judged, per exported size', () => {
    expect(uncheckedWaiting(fams, null)).toBe(2);
    expect(uncheckedWaiting(fams, new Set([1, 2]))).toBe(1);
    expect(waitsUnchecked(fams[1].candidates[2])).toBe(false); // a leak is «left», not this
  });

  it('«as drawn» for a size takes its unchecked outlines on every piece; undo is the last word', () => {
    const on: PieceEdit = { kind: 'as-drawn', rank: 0, on: true };
    const done = applyAsDrawn(fams, [on]);
    expect(done[0].candidates[0].operatorAsDrawn).toBe(true);
    expect(done[1].candidates[0].operatorAsDrawn).toBe(true);
    expect(done[0].candidates[2].operatorAsDrawn).toBeUndefined(); // ready: nothing to confirm
    expect(uncheckedWaiting(done, null)).toBe(1);
    const off: PieceEdit[] = [on, { kind: 'as-drawn', rank: 0, on: false }];
    expect(asDrawnRanks(off).size).toBe(0);
    expect(applyAsDrawn(fams, off)).toBe(fams);
    expect(uncheckedWaiting(applyAsDrawn(fams, off), null)).toBe(2);
  });
});
