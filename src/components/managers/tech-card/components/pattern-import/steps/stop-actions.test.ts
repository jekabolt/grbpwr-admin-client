import { describe, expect, it } from 'vitest';

import { GRAIN_OUTSIDE } from 'lib/pattern-import/types';
import type { PieceCandidate, PieceFamily } from 'lib/pattern-import/types';
import { absentActions, applyAbsentSizes } from 'lib/pattern-import/pieces/absent-size';
import { waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';

import {
  checkFixActions,
  confirmActions,
  cutlistActions,
  detailsFamilies,
  foldMissActions,
  offsetBlockActions,
  piecesToUse,
  stopActions,
  type Stop,
} from './stop-actions';

const stops: Stop[] = [
  { kind: 'cutlist', pieces: [] },
  { kind: 'cutlist', pieces: [{ seed: 1, unfolded: false }] },
  {
    kind: 'cutlist',
    pieces: [
      { seed: 0, unfolded: false },
      { seed: 1, unfolded: true },
      { seed: 2, unfolded: false },
    ],
  },
  { kind: 'fold-miss', miss: {} },
  { kind: 'fold-miss', miss: { overrule: { kind: 'run', sizes: ['00-0'] } } },
];

describe('stop → actions', () => {
  it('every stop has an action', () => {
    for (const s of stops) expect(stopActions(s).length).toBeGreaterThan(0);
  });

  it('the cutting-list question offers the unfold tick of every piece on its own card', () => {
    const a = cutlistActions([
      { seed: 0, unfolded: false },
      { seed: 1, unfolded: true },
    ]);
    expect(a).toEqual([
      { kind: 'unfold', seed: 0, on: false },
      { kind: 'unfold', seed: 1, on: true },
      { kind: 'list-right' },
    ]);
  });
});

describe('the picked fold does not unfold', () => {
  it("only the 'run' guess refused: the operator may unfold anyway, in every refused size", () => {
    const a = foldMissActions({ overrule: { kind: 'run', sizes: ['00-0', '2-4'] } });
    expect(a.map((x) => x.kind)).toEqual(['pick-again', 'not-fold', 'unfold-anyway']);
    expect(a[2]).toEqual({ kind: 'unfold-anyway', sizes: ['00-0', '2-4'] });
  });

  it('a self-crossing unfold (no overrule) offers no unfold anyway', () => {
    expect(foldMissActions({}).map((x) => x.kind)).toEqual(['pick-again', 'not-fold']);
  });
});

const ring = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 80 },
  { x: 0, y: 80 },
];
const cand = (rank: number, outcome: PieceCandidate['outcome'], extra = {}) =>
  ({ rank, outcome, outer: ring, areaMm2: 8000, ...extra }) as unknown as PieceCandidate;
const family = (seed: number, candidates: PieceCandidate[]) =>
  ({ seed, candidates }) as unknown as PieceFamily;

describe('details step: which pieces it lists', () => {
  it('lists a piece whose tiny size the operator rescued, and offers its unfold tick', () => {
    const rescued = family(1, [cand(0, 'closed'), cand(1, 'tiny', { operatorCorner: ring })]);
    const scrap = family(5, [cand(0, 'closed'), cand(1, 'tiny')]);
    const shown = detailsFamilies([family(0, [cand(0, 'closed')]), rescued, scrap]);
    expect(shown.map((f) => f.seed)).toEqual([0, 1]);
    const a = cutlistActions(shown.map((f) => ({ seed: f.seed, unfolded: false })));
    expect(a).toContainEqual({ kind: 'unfold', seed: 1, on: false });
    expect(a.some((x) => x.kind === 'unfold' && x.seed === 5)).toBe(false);
  });

  it('a size derived from its neighbours is a cut as well; an accepted section alone is not', () => {
    const derived = family(2, [cand(0, 'tiny', { adjacentGrade: { points: ring, from: [0, 2] } })]);
    const section = family(3, [cand(0, 'tiny', { operatorSection: { pts: ring } })]);
    expect(detailsFamilies([derived, section]).map((f) => f.seed)).toEqual([2]);
  });
});

describe('a check answered on the details step opens on its piece', () => {
  const seedOf = (block: string) => ({ BLT_00_0: 7, BLT_2_4: 7, FP_26_28: 3 })[block];
  it('G5 «grainline outside the cut»: draw grainline on that piece', () => {
    const check = {
      id: 'G5-features' as const,
      blocks: ['BLT_00_0', 'BLT_2_4'],
      places: [
        {
          block: 'BLT_00_0',
          at: [1, 2] as [number, number],
          rel: [0.5, 1.1] as [number, number],
          mm: 3,
          what: GRAIN_OUTSIDE,
        },
      ],
    };
    const a = stopActions({ kind: 'check', check, seedOf });
    expect(a).toEqual([{ kind: 'draw-grain', seed: 7 }]);
  });

  it('another G5 failure (a notch off the line) selects the piece', () => {
    const check = { id: 'G5-features' as const, blocks: ['FP_26_28'] };
    expect(checkFixActions(check, seedOf)).toEqual([{ kind: 'open-piece', seed: 3 }]);
  });
});

describe('stage 5: a soft check left to confirm', () => {
  const seedOf = () => 1;
  it('every to-confirm state has an action: confirm, one per piece', () => {
    const check = {
      id: 'G4-hausdorff' as const,
      blocks: ['BP_00-0', 'BP_6-8', 'FP_2-4'],
      toConfirm: [
        { block: 'BP_00-0', cut: 'a' },
        { block: 'BP_6-8', cut: 'b' },
        { block: 'FP_2-4', cut: 'c' },
      ],
    };
    const a = stopActions({ kind: 'check', check, seedOf });
    expect(a.filter((x) => x.kind === 'confirm')).toEqual([
      { kind: 'confirm', identity: 'BP' },
      { kind: 'confirm', identity: 'FP' },
    ]);
  });

  it('an unconditional block has no confirm action', () => {
    const check = { id: 'G1-roundtrip' as const, blocks: ['BP_00-0'] };
    expect(confirmActions(check, (b) => b).length).toBe(0);
    expect(stopActions({ kind: 'check', check, seedOf }).some((x) => x.kind === 'confirm')).toBe(
      false,
    );
  });
});

describe('stage 2: one answer to "does this size wait for the operator"', () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ];
  const size = (rank: number, extra: Partial<PieceCandidate> = {}) =>
    ({ seed: 1, rank, outcome: 'closed', outer: ring, ...extra }) as PieceCandidate;
  const held = { status: 'held', issues: [] } as unknown as PieceCandidate['guard'];
  const fam = (...candidates: PieceCandidate[]) =>
    ({ seed: 1, candidates }) as unknown as PieceFamily;

  it('a tiny fill the operator rebuilt at a corner no longer waits (the autopilot used to call it open)', () => {
    expect(waitsForOperator(size(1, { outcome: 'tiny' }))).toBe(true);
    expect(waitsForOperator(size(1, { outcome: 'tiny', operatorCorner: ring }))).toBe(false);
  });

  it('a closed fill the guard held waits until a decision (the autopilot used to call it closed)', () => {
    expect(waitsForOperator(size(1, { guard: held }))).toBe(true);
    expect(waitsForOperator(size(1, { guard: held, operatorCorner: ring }))).toBe(false);
    const shared = { ...fam(size(1, { guard: held })), sharedOutline: { confirmed: true } };
    expect(waitsForOperator(shared.candidates[0], shared as PieceFamily)).toBe(false);
  });

  it('a size derived from its neighbours and a section alone', () => {
    const derived = size(1, { outcome: 'leak', adjacentGrade: { points: ring } as never });
    expect(waitsForOperator(derived)).toBe(false);
    const section = size(1, { outcome: 'leak', operatorSection: { points: ring } as never });
    expect(waitsForOperator(section)).toBe(true);
  });

  it('«use N pieces» counts a region whose open size the operator confirmed (Oahu: 3, not 2)', () => {
    const back = fam(size(4, { outcome: 'tiny', operatorCorner: ring }), size(5));
    const front = fam(size(7, { guard: held, operatorCorner: ring }), size(8));
    const belt = fam(size(1), size(2));
    expect(piecesToUse([back, front, belt])).toBe(3);
    expect(piecesToUse([fam(size(4, { outcome: 'tiny' })), front, belt])).toBe(2);
    expect(piecesToUse([fam(size(7, { guard: held })), belt])).toBe(1);
  });

  it('an open size has both answers, and they act on different things (stage 2)', () => {
    const open = size(4, { outcome: 'leak' });
    const acts = absentActions(open);
    expect(acts.map((a) => a.kind)).toEqual(['not-in-piece', 'not-in-file']);
    const [piece, file] = acts;
    // this pair, by an edit — vs the whole file, on the sizes step
    expect(piece).toMatchObject({ kind: 'not-in-piece', edit: { kind: 'absent-size', rank: 4 } });
    expect(file).toEqual({ kind: 'not-in-file', rank: 4, to: 'sizes' });
    expect(absentActions(size(5))).toEqual([]);
  });

  it('an offset that cannot be written: fix the outline at the place, or the size out — never confirm (stage 2 item 4)', () => {
    const cut = size(4);
    const blocked = {
      seed: cut.seed,
      offset: { rank: 4, line: 'seam' as const, at: { x: 120, y: 340 }, mm: 3.1 },
    };
    const acts = offsetBlockActions(blocked, cut);
    expect(acts.map((a) => a.kind)).toEqual(['fix-outline', 'not-in-piece']);
    expect(acts[0]).toEqual({
      kind: 'fix-outline',
      seed: cut.seed,
      rank: 4,
      at: { x: 120, y: 340 },
    });
    expect(
      stopActions({ kind: 'offset', blocked, candidate: cut }).map((a) => a.kind),
    ).not.toContain('confirm');
    // the size has a cut: «not in this piece» is made over it on purpose, and it holds
    const edit = acts[1].kind === 'not-in-piece' ? acts[1].edit : undefined;
    expect(edit).toMatchObject({ kind: 'absent-size', rank: 4, overCut: true });
    const [f] = applyAbsentSizes([fam(cut, size(5))], [edit!]);
    expect(f.candidates[0].operatorAbsent).toEqual({ reason: 'not-in-piece' });
    // a plain mark (no overCut) on a size with a cut still does not apply
    const [g] = applyAbsentSizes([fam(cut, size(5))], [{ ...edit!, overCut: undefined }]);
    expect(g.candidates[0].operatorAbsent).toBeUndefined();
  });

  it('a size the operator marked absent waits for nobody: its region is used (stage 2)', () => {
    const absent = size(4, { outcome: 'leak', operatorAbsent: { reason: 'not-in-piece' } });
    expect(waitsForOperator(absent)).toBe(false);
    expect(piecesToUse([fam(absent, size(5))])).toBe(1);
  });
});
