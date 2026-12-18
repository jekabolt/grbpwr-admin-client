// b9, 7 Dec (A): an open «left» row shows its own place; with no point, the ring the program tried.
import { describe, expect, it } from 'vitest';

import type { PieceCandidate } from 'lib/pattern-import/types';
import { rowPlace } from './left-place';
import { leakReason } from './outline-reasons';

const pt = (x: number, y: number) => ({ x, y });
const cand = (o: Partial<PieceCandidate>) =>
  ({ outcome: 'leak', outer: [], ...o }) as unknown as PieceCandidate;

describe('the place a «left» row shows', () => {
  it('a leak: its mouth', () => {
    expect(rowPlace(cand({ leakAt: pt(1, 2) }))).toEqual({ places: [pt(1, 2)], tried: null });
  });
  it('a held outline: every point of the check, in order', () => {
    const c = cand({
      outcome: 'closed',
      guard: { status: 'held', issues: [{ at: pt(1, 1) }, { at: pt(5, 5) }] },
    } as unknown as Partial<PieceCandidate>);
    expect(rowPlace(c).places).toEqual([pt(1, 1), pt(5, 5)]);
  });
  it('no point: the prediction the program tried, and its own reason in words', () => {
    const pred = [pt(0, 0), pt(10, 0), pt(10, 10)];
    const c = cand({ gradeHint: { pred, from: [0, 2], refusals: ['E3-topology'] } });
    expect(rowPlace(c)).toEqual({ places: [], tried: pred });
    expect(leakReason(c)).toBe('The outline the program tried crosses or turns back on itself.');
  });
  it('nothing recorded: no place, the general words', () => {
    expect(rowPlace(cand({}))).toEqual({ places: [], tried: null });
    expect(leakReason(cand({}))).toBe(
      'The lines on the sheet could not confirm a closed cut for this size.',
    );
  });
  it('a size derived from its neighbours has no place of its own', () => {
    expect(rowPlace(cand({ leakAt: pt(1, 2), adjacentGrade: {} } as never)).places).toEqual([]);
  });
});
