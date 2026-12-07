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

describe('6f, 7 Dec: «as drawn» on a size the operator already closed (shape, copy, strokes, ladder)', () => {
  // what is on the candidate after the pipeline's last step, for each kind of operator decision
  const decided = {
    shape: { operatorShape: { from: [0, 2] as [number, number], key: 'k', noPrintMm: 3 } },
    copy: { operatorLine: { foundMm: 0, outlineOf: 2, stretches: [] } },
    strokes: { operatorLine: { foundMm: 125, stretches: [] } },
    ladder: {
      operatorShape: { from: [0, 2] as [number, number], key: 'k', noPrintMm: 3 },
      operatorLadder: { from: [0, 2] as [number, number], key: 'k', noPrintMm: 3 },
    },
  };
  const asDrawn1: PieceEdit[] = [{ kind: 'as-drawn', rank: 1, on: true } as PieceEdit];
  for (const [kind, rec] of Object.entries(decided)) {
    it(`${kind}: the record stays, the flag is laid over it, the size stops waiting`, () => {
      const f = fam(1, { ...cand(1, 'not-judged'), ...rec } as ReturnType<typeof cand>);
      // before: closed by the operator, still unchecked — it waits like any other
      expect(waitsUnchecked(f.candidates[0])).toBe(true);
      const c = applyAsDrawn([f], asDrawn1)[0].candidates[0];
      expect(c.operatorAsDrawn).toBe(true);
      for (const k of Object.keys(rec))
        expect(c[k as keyof typeof c]).toEqual(rec[k as keyof typeof rec]);
      expect(waitsUnchecked(c)).toBe(false);
    });
  }
});
