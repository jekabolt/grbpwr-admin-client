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
import { cutOf } from '../operator-cut';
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

it('lays the operator-selected PDF corner on just the reviewed size without a size layer', () => {
  const unknown = { ...set, printedInk: [] };
  const sourceSheet = {
    ...sheet,
    paths: [
      { id: 0, style: 0, closed: false, src: source.strokes[0].src, pts: source.strokes[0].pts },
    ],
  };
  const trace = [p(20, 25), square[0], p(25, 20)].map((at) => ({ at, radius: 0.2 }));
  const selection = {
    baseKind: 'place' as const,
    issue: p(21, 21),
    pin: square[0],
    handles: [],
    pdfTrace: trace,
  };
  const r = previewCorner(base, sourceSheet, unknown, run, selection);
  expect(r.error).toBeUndefined();
  expect(r.patch).toContainEqual(square[0]);
  const changes = [
    {
      ...edit(selection),
      expectedPatch: r.patch,
      expectedResultPatch: r.patch,
      expectedBaseKey: r.baseKey,
    },
  ];
  const families = family(base);
  const other = { ...base, rank: 1 };
  families[0].candidates.push(other);
  const otherPiece = { ...base, seed: 1 };
  families.push({ ...families[0], seed: 1, candidates: [otherPiece] });
  const updated = applyPlaceEdits(families, sourceSheet, unknown, run, [], changes);
  expect(updated[0].candidates[0].operatorCorner).toContainEqual(square[0]);
  expect(updated[0].candidates[1]).toBe(other);
  expect(updated[1].candidates[0]).toBe(otherPiece);
  expect(
    previewCorner(base, sourceSheet, unknown, run, {
      ...selection,
      pdfTrace: [trace[0], { at: p(21, 24), radius: 0.1 }, trace[2]],
    }).error,
  ).toBeTruthy();
});

it('palto.pdf: replay keeps the explicitly selected printed vertex of the repaired corner', () => {
  // Saved sheet, seed 1 / native size 72. Three original PDF marks on the same tile.
  // The local cut vertices are preserved; distant edges only close this test outline.
  const strokes = [
    {
      id: 19537,
      src: { file: '0', page: 30, op: 107, sub: 187 },
      pts: [p(32.239239921, 1224.479778057), p(35.193303874, 1224.965189282)],
    },
    {
      id: 19549,
      src: { file: '0', page: 30, op: 107, sub: 199 },
      pts: [p(20.412056188, 1222.508522016), p(23.366472654, 1223.003803622)],
    },
    {
      id: 19289,
      src: { file: '0', page: 30, op: 83, sub: 69 },
      pts: [p(20.700095049, 1216.573144809), p(20.07226833, 1219.656581253)],
    },
  ].map((stroke) => ({ ...stroke, closed: false, style: 0 }));
  const contour = [
    p(118.126005503, 1237.912308717),
    p(38.148072855, 1225.460470888),
    p(30.351228933, 1224.167697416),
    p(28.697077391, 1225.106199977),
    p(28.491409865, 1226.346601049),
    p(21.361478861, 1225.126724688),
    p(19.727632747, 1225.738143134),
    p(21.111302161, 1208.773076421),
    p(24.532622889, 1157.591274583),
    p(322.420584702, 1056.545825005),
    p(572.204874618, 1067.482136373),
    p(631.797051636, 1107.995748686),
  ];
  const candidate = { ...base, outer: contour, cornerBase: undefined, seed: 1 };
  const sourceSheet = { ...sheet, paths: strokes };
  const unknown = { ...set, printedInk: [] };
  const [start, vertex, end] = [strokes[0].pts[0], strokes[1].pts[0], strokes[2].pts[1]];
  const choice: CornerSelection = {
    baseKind: 'place',
    issue: contour[3],
    pin: start,
    handles: [],
    pdfTrace: [start, vertex, end].map((at) => ({ at, radius: 0.1 })),
  };
  const preview = previewCorner(candidate, sourceSheet, unknown, run, choice);
  expect(preview.error).toBeUndefined();
  const saved = {
    ...edit(choice),
    seed: 1,
    expectedPatch: preview.patch,
    expectedResultPatch: preview.patch,
    expectedBaseKey: preview.baseKey,
  };
  const families = family(candidate);
  families[0].seed = 1;
  const [result] = applyPlaceEdits(
    families,
    sourceSheet,
    unknown,
    run,
    [],
    [structuredClone(saved)],
  );
  expect(cutOf(result.candidates[0])?.outer).toContainEqual(vertex);
  expect(result.candidates[0].operatorCorner).not.toContainEqual(contour[3]);
});

it('a mark on the rendered PDF can be used without vector ink only on its source page', () => {
  const unknown = { ...set, printedInk: [] };
  const trace = [p(20, 25), square[0], p(25, 20)].map((at) => ({
    at,
    radius: 0.2,
    printedPage: { file: page.file, page: page.page },
  }));
  const choice: CornerSelection = {
    baseKind: 'place',
    issue: p(21, 21),
    pin: square[0],
    handles: [],
    pdfTrace: trace,
  };
  expect(previewCorner(base, sheet, unknown, run, choice).patch).toContainEqual(square[0]);
  const free = { at: p(20.3, 20.4), radius: 0, free: true as const };
  const manual = { ...choice, pdfTrace: [trace[0], free, trace[2]] };
  const preview = previewCorner(base, sheet, unknown, run, manual);
  expect(preview.error).toBeUndefined();
  expect(preview.patch).toContainEqual(free.at);
  const saved = {
    ...edit(manual),
    expectedBaseKey: preview.baseKey,
    expectedPatch: preview.patch,
    expectedResultPatch: preview.patch,
  };
  const [replayed] = applyPlaceEdits(
    family(base),
    sheet,
    unknown,
    run,
    [],
    [structuredClone(saved)],
  );
  expect(replayed.candidates[0].operatorCorner).toContainEqual(free.at);
  // Both ends are off the existing cut, as on a displaced PDF outline.
  const displaced = {
    ...choice,
    pdfTrace: [p(19, 25), p(19, 19), p(25, 19)].map((at) => ({
      at,
      radius: 0,
      free: true as const,
    })),
  };
  const joined = previewCorner(base, sheet, unknown, run, displaced);
  expect(joined.error).toBeUndefined();
  expect(joined.patch).toEqual([p(20, 25), p(19, 25), p(19, 19), p(25, 19), p(25, 20)]);
  const decision = {
    ...edit(displaced),
    expectedBaseKey: joined.baseKey,
    expectedPatch: joined.patch,
    expectedResultPatch: joined.patch,
  };
  const [restored] = applyPlaceEdits(
    family(base),
    sheet,
    unknown,
    run,
    [],
    [structuredClone(decision)],
  );
  expect(restored.candidates[0].operatorCorner).toEqual(expect.arrayContaining(joined.patch!));
  const wrongPage = { ...trace[1], printedPage: { file: page.file, page: 1 } };
  const missed = previewCorner(base, sheet, unknown, run, {
    ...choice,
    pdfTrace: [trace[0], wrongPage],
  });
  expect(missed.handles).toEqual([trace[0].at]);
  expect(missed.patch).toBeUndefined();
});

it('saves a point-by-point repair on the reviewed corner and retains the other fault', () => {
  const selection = {
    ...select(false),
    pdfTrace: [p(20, 25), square[0], p(25, 20)].map((at) => ({
      at,
      radius: 0,
      free: true as const,
    })),
  };
  const reviewed = preview(base, selection);
  expect(reviewed.error).toBeUndefined();
  expect(reviewed.localOnly).toBe(true);
  const applied = replay([
    {
      ...edit(selection),
      acceptLocal: true,
      expectedPatch: reviewed.patch,
      expectedResultPatch: reviewed.patch,
      expectedBaseKey: reviewed.baseKey,
    },
  ]);
  expect(applied.operatorSection?.points).toContainEqual(square[0]);
  expect(applied.operatorSection?.guard.status).toBe('held');
});

it('retains the drawn line when the corner is still held and replays its exact geometry', () => {
  const selection = {
    ...select(false),
    pdfTrace: [p(20, 26), p(19, 19), p(26, 20)].map((at) => ({
      at,
      radius: 0,
      free: true as const,
    })),
  };
  expect(preview(base, selection).error).toBeTruthy();
  const manual = { ...selection, keepForReview: true };
  const reviewed = preview(base, manual);
  expect(reviewed.error).toBeUndefined();
  expect(reviewed.reviewWarning).toBeTruthy();
  const saved = {
    ...edit(manual),
    acceptLocal: true,
    expectedPatch: reviewed.patch,
    expectedResultPatch: reviewed.patch,
    expectedBaseKey: reviewed.baseKey,
  };
  const applied = replay([saved]);
  expect(applied.operatorSection?.points).toContainEqual(p(19, 19));
  expect(applied.operatorSection?.guard.status).toBe('held');
  expect(applied.operatorCorner).toBeUndefined();
  expect(replay([{ ...saved, expectedBaseKey: 'stale' }]).operatorSection).toBeUndefined();
});

it('confirms successive hand drawn sections and closes the size only after the last place', () => {
  const edits: PieceEdit[] = [];
  let candidate = base;
  for (const right of [false, true]) {
    const trace = right ? [p(80, 74), p(81, 81), p(74, 80)] : [p(20, 26), p(19, 19), p(26, 20)];
    const selection = {
      ...select(right),
      confirmTrace: true,
      pdfTrace: trace.map((at) => ({ at, radius: 0, free: true as const })),
    };
    const checked = preview(candidate, selection);
    expect(checked.error).toBeUndefined();
    expect(checked.remaining).toBe(right ? 0 : 1);
    edits.push({
      ...edit(selection),
      acceptLocal: checked.localOnly,
      expectedBaseKey: checked.baseKey,
      expectedPatch: checked.patch,
      expectedResultPatch: checked.patch,
    });
    candidate = replay(edits);
    expect(candidate.operatorPatches?.at(-1)).toEqual(expect.arrayContaining(trace));
  }
  expect(candidate.operatorCorner).toEqual(expect.arrayContaining([p(19, 19), p(81, 81)]));
});

it('applies the operator decision on the reviewed worker snapshot and restores it on undo', async () => {
  const { Session } = await import('../../worker/session');
  const session = new Session(1, [
    { name: 'pattern.pdf', bytes: new TextEncoder().encode('%PDF-1.4\n').buffer },
  ]);
  const input = { opts: { cellMm: 0.5, snapMm: 0.3, variant: null }, edits: [] };
  const ctx = { progress: () => {}, checkCancel: () => {} };
  Object.assign(session, {
    sheet,
    run,
    wallSet: set,
    sharedReviewBase: {
      input: JSON.stringify(input),
      output: { seeds: [], families: family(base) },
    },
  });
  const selection = {
    ...select(false),
    confirmTrace: true,
    onReviewedBase: true,
    pdfTrace: [p(20, 26), p(19, 19), p(26, 20)].map((at) => ({
      at,
      radius: 0,
      free: true as const,
    })),
  };
  const reviewed = preview(base, selection);
  const decision = {
    ...edit(selection),
    acceptLocal: reviewed.localOnly,
    expectedBaseKey: reviewed.baseKey,
    expectedPatch: reviewed.patch,
    expectedResultPatch: reviewed.patch,
  };
  const out = await session.runStage('pieces', { ...input, edits: [decision] }, ctx);
  expect(out.families[0].candidates[0].operatorSection?.patch).toEqual(reviewed.patch);
  expect(
    (await session.runStage('pieces', input, ctx)).families[0].candidates[0].operatorSection,
  ).toBeUndefined();
});
