import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily, PtMm } from '../types';

import { anchorOf, applyLadder, ladderEdit, ladderPreview } from './size-ladder';

/** A pentagon (five corners, so the pair model can match them) scaled by `k`. */
const shape = (k: number): PtMm[] => {
  const base = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 120, y: 60 },
    { x: 50, y: 110 },
    { x: -20, y: 60 },
  ];
  const out: PtMm[] = [];
  for (let i = 0; i < base.length; i++) {
    const a = base[i];
    const b = base[(i + 1) % base.length];
    for (let t = 0; t < 20; t++)
      out.push({ x: (a.x + ((b.x - a.x) * t) / 20) * k, y: (a.y + ((b.y - a.y) * t) / 20) * k });
  }
  return out;
};
const cand = (rank: number, extra: Partial<PieceCandidate> = {}) =>
  ({ seed: 4, rank, outcome: 'closed', outer: shape(1 + rank * 0.05), ...extra }) as PieceCandidate;
const fam = (cs: PieceCandidate[]) => ({ seed: 4, candidates: cs }) as unknown as PieceFamily;

describe('the size ladder from two anchors the operator chose', () => {
  it('anchors: own cut yes; a copy, a prediction, as drawn or an open size no', () => {
    expect(anchorOf(cand(0)).why).toBe('print');
    const built = cand(0, {
      operatorCorner: shape(1),
      operatorLine: { foundMm: 300, stretches: [] },
    } as Partial<PieceCandidate>);
    expect(anchorOf(built)).toMatchObject({ ok: true, why: 'strokes' });
    expect(anchorOf(cand(0, { operatorShape: { from: [1, 2], key: 'k', noPrintMm: 0 } })).ok).toBe(
      false,
    );
    expect(anchorOf(cand(0, { operatorAsDrawn: true } as Partial<PieceCandidate>)).ok).toBe(false);
    expect(anchorOf(cand(0, { outcome: 'leak', outer: [] } as Partial<PieceCandidate>)).why).toBe(
      'open',
    );
  });

  it('builds every other size between A and B, same ring where the size already matches', () => {
    const f = fam([
      cand(0),
      cand(1, { outcome: 'leak', outer: [] } as Partial<PieceCandidate>),
      cand(2),
      cand(3),
    ]);
    const p = ladderPreview(f, 0, 2);
    expect(p.refused).toBeUndefined();
    expect(p.rows.map((r) => r.state)).toEqual(['anchor', 'built', 'anchor', 'built']);
    const r3 = p.rows.find((r) => r.rank === 3)!;
    expect(r3.extrapolated).toBe(true);
    // beyond A..B and an open size: only the open one inside A..B is in the batch by default
    expect(r3.pick).toBe(false);
    expect(p.rows.find((r) => r.rank === 1)!.pick).toBe(true);
    expect(r3.sameRing).toBe(true);
    expect(p.rows.find((r) => r.rank === 1)!.sameRing).toBeUndefined();
    expect(p.rows.some((r) => r.outOfOrder)).toBe(false);
  });

  it('an extrapolated size is built only on the word: its edit says beyond', () => {
    const f = fam([
      cand(0),
      cand(1),
      cand(2, { outcome: 'leak', outer: [] } as Partial<PieceCandidate>),
    ]);
    const p = ladderPreview(f, 0, 1);
    expect(ladderEdit(p, 2)).toMatchObject({ beyond: true });
    expect(applyLadder([f], [ladderEdit(p, 2)!])[0].candidates[2].operatorShape?.beyond).toBe(true);
  });

  it('refuses a copy as an anchor', () => {
    const f = fam([
      cand(0),
      cand(1),
      cand(2, {
        operatorLine: { foundMm: 0, outlineOf: 0, stretches: [] },
      } as Partial<PieceCandidate>),
    ]);
    expect(ladderPreview(f, 0, 2).refused).toMatch(/cannot carry/);
  });

  it('one edit per size; an edit whose anchor changed since is not laid on', () => {
    const open = cand(1, { outcome: 'leak', outer: [] } as Partial<PieceCandidate>);
    const f = fam([cand(0), open, cand(2)]);
    const e = ladderEdit(ladderPreview(f, 0, 2), 1)!;
    expect(e).toMatchObject({ kind: 'ladder', seed: 4, rank: 1, from: [0, 2] });
    const laid = applyLadder([f], [e])[0].candidates[1];
    expect(laid.operatorLadder?.from).toEqual([0, 2]);
    expect(laid.operatorCorner?.length).toBeGreaterThan(2);
    // for the gate, the check and the manifest: the same record as a shape taken (shape-from)
    expect(laid.operatorShape).toMatchObject({ from: [0, 2], key: e.key });
    // and it is no anchor for another ladder
    expect(anchorOf(laid).ok).toBe(false);
    // anchor B moved: the key no longer matches — the size stays open, with the reason
    const moved = fam([cand(0), open, cand(2, { outer: shape(1.3) })]);
    const back = applyLadder([moved], [e])[0].candidates[1];
    expect(back.operatorLadder).toBeUndefined();
    expect(back.operatorCorner).toBeUndefined();
    expect(back.operatorLadderStale?.why).toMatch(/changed since the ladder was built/);
  });
});
