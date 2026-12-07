import { describe, expect, it } from 'vitest';
import type {
  ChainSet,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  PtMm,
  Sheet,
  SizeRun,
} from '../../types';
import { bboxOf } from '../geom';
import { prepareGuard } from '../guard';
import { samples } from '../guard/geometry';
import type { GuardPage } from '../guard/pdf-ink';
import {
  applyPlaceEdits,
  EARLIER_REFUSED,
  previewCorner,
  replayCornerChoices,
  type CornerSelection,
} from './corner';
const p = (x: number, y: number): PtMm => ({ x, y });
const square = [p(20, 20), p(80, 20), p(80, 80), p(20, 80)];
const damaged = samples(
  [p(20, 22), p(22, 20), square[1], p(80, 78), p(78, 80), square[3]],
  2,
  true,
);
const page: Sheet['poses'][number] = {
  file: '0',
  page: 0,
  widthMm: 100,
  heightMm: 100,
  residualMm: 0,
  toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
};
const sheet: Sheet = {
  id: 0,
  poses: [page],
  pairs: [],
  bbox: bboxOf(square),
  missing: [],
  paths: [],
  texts: [],
  rasters: [],
  styles: [],
  warnings: [],
};
const lines = square.map((a, i) => samples([a, square[(i + 1) % 4]], 1, false));
const set: ChainSet = {
  chains: [],
  classes: [
    {
      id: 0,
      sizeLabel: 'S',
      role: 'size',
      chains: [],
      evidence: [],
      confidence: 1,
      totalLengthMm: 240,
    },
  ],
  bundles: [],
  orphans: [],
  warnings: [],
  printedInk: [{ classId: 0, lines }],
};
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [{ rank: 0, classId: 0, label: 'S', file: '0' }],
};
const source: GuardPage = {
  pose: page,
  styles: [
    {
      id: 0,
      widthMm: 0.3,
      dash: [3, 1],
      strokeRgb: [0, 0, 0],
      layer: null,
      fill: false,
      clip: null,
    },
  ],
  printedDashes: [{ size: 'S', width: 0.3, dash: [3, 1] }],
  strokes: [
    {
      style: 0,
      closed: false,
      src: { file: '0', page: 0, op: 1, sub: 0 },
      clip: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      pts: [p(20, 50), square[0], p(50, 20)],
    },
  ],
};
const judged = prepareGuard(sheet, set, run, new Map([['S', lines]]));
const guard = judged(damaged, 'S');
const base: PieceCandidate = {
  seed: 0,
  rank: 0,
  outer: damaged,
  outcome: 'closed',
  walls: [],
  inside: [],
  textsInside: [],
  bbox: bboxOf(square),
  p95Mm: 0,
  areaMm2: 3596,
  sourceCoverage: 1,
  guard,
  cornerBase: { points: damaged, guard },
};
const select = (right: boolean): CornerSelection => {
  const handles = right
    ? [p(80, 68), p(80, 74), p(74, 80), p(68, 80)]
    : [p(20, 32), p(20, 26), p(26, 20), p(32, 20)];
  const target = right ? square[2] : square[0];
  return {
    issue: guard.issues.find((f) => Math.hypot(f.at.x - target.x, f.at.y - target.y) < 1)!.at,
    pin: handles[1],
    handles,
  };
};
const preview = (c: PieceCandidate, s: CornerSelection, pages: GuardPage[] = []) =>
  previewCorner(c, sheet, set, run, s, pages);
const replay = (es: PieceEdit[], pages: GuardPage[] = []) =>
  replayCornerChoices(base, sheet, set, run, pages, es);
const edit = (s: CornerSelection): Extract<PieceEdit, { kind: 'corner' }> => ({
  kind: 'corner',
  seed: 0,
  rank: 0,
  ...s,
});

// 5a: an edit opened at a place — a gate place on the check step — not at a guard fault
const family = (c: PieceCandidate): PieceFamily[] => [
  { seed: 0, candidates: [c] } as unknown as PieceFamily,
];
const atPlace = (s: CornerSelection): CornerSelection => ({
  ...s,
  // the place: a point of the written outline near the corner, not a fault of the guard
  issue: p(80, 77),
  baseKind: 'place',
});
const placeEdit = (c: PieceCandidate, s: CornerSelection) => {
  const r = previewCorner(c, sheet, set, run, s, []);
  return {
    kind: 'corner' as const,
    seed: 0,
    rank: 0,
    ...s,
    handles: r.handles,
    expectedPatch: r.patch,
    expectedResultPatch: r.patch,
    expectedBaseKey: r.baseKey,
  };
};

describe('5a: an outline edited at a place', () => {
  it('opening a place and leaving it changes nothing', () => {
    const fams = family(base);
    expect(applyPlaceEdits(fams, sheet, set, run, [], [])).toBe(fams);
    // a corner choice of the old kind is not taken for a place edit, nor the other way round
    expect(replayCornerChoices(base, sheet, set, run, [], [])).toEqual(base);
  });

  it('a place on an operator outline is previewed by the same guard and kept when it adds no fault', () => {
    const accepted: PieceCandidate = {
      ...base,
      cornerBase: undefined,
      guard: { ...guard, status: 'ready', issues: [] },
      operatorCorner: damaged,
    };
    const s = atPlace(select(true));
    const r = previewCorner(accepted, sheet, set, run, s, []);
    expect(r.error).toBeUndefined();
    expect(r.patch?.length).toBeGreaterThan(1);
    // the fault left (the other corner) was on the outline before: the section is kept whole
    expect(r.localOnly).toBeUndefined();
    const e = placeEdit(accepted, s);
    const [after] = applyPlaceEdits(family(accepted), sheet, set, run, [], [e]);
    const c = after.candidates[0];
    expect(c.operatorCorner).not.toEqual(damaged);
    expect(c.operatorPatches).toHaveLength(1);
    // the same undo: without the edit the outline is the operator's as before
    const [undone] = applyPlaceEdits(family(accepted), sheet, set, run, [], []);
    expect(undone.candidates[0].operatorCorner).toBe(damaged);
  });

  it('a place edit never rides in the corner replay, and a stale one stops', () => {
    const s = atPlace(select(true));
    const e = placeEdit(base, s);
    expect(replayCornerChoices(base, sheet, set, run, [], [e])).toEqual(base);
    const stale = { ...e, expectedBaseKey: 'stale' };
    const [kept] = applyPlaceEdits(family(base), sheet, set, run, [], [stale]);
    const { placeRefused, ...rest } = kept.candidates[0];
    expect(rest).toEqual(base);
    // b9, Leah 00 (7 Dec): a refused edit is said with the worker's reason, not shown as saved
    expect(placeRefused).toEqual([{ edit: 0, error: expect.stringMatching(/changed/) }]);
  });

  it('after a refused edit the later ones on the size are named as not applied; order unchanged', () => {
    const s = atPlace(select(true));
    const e = placeEdit(base, s);
    const stale = { ...e, expectedBaseKey: 'stale' };
    const other = { kind: 'absent-size', seed: 99, rank: 0, reason: 'not-in-piece' } as const;
    const [kept] = applyPlaceEdits(
      family(base),
      sheet,
      set,
      run,
      [],
      [other as unknown as PieceEdit, stale, e],
    );
    expect(kept.candidates[0].operatorCorner).toBe(base.operatorCorner);
    expect(kept.candidates[0].placeRefused).toEqual([
      { edit: 1, error: expect.stringMatching(/changed/) },
      { edit: 2, error: EARLIER_REFUSED },
    ]);
    // the same edit alone lies, and nothing is said
    const [laid] = applyPlaceEdits(family(base), sheet, set, run, [], [e]);
    expect(laid.candidates[0].placeRefused).toBeUndefined();
  });

  it('a size derived from its neighbours has no place to edit', () => {
    const derived = { ...base, adjacentGrade: { points: damaged } } as unknown as PieceCandidate;
    expect(previewCorner(derived, sheet, set, run, atPlace(select(true)), []).error).toMatch(
      /no longer available/,
    );
  });
});
