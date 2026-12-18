import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceEdit, PtMm, Sheet, SizeRun } from '../../types';
import { buildPieceSpecsDetailed } from '../../semantics/build';
import { proposeSizeMap } from '../../sizes/map';
import { bboxOf } from '../geom';
import { prepareGuard } from '../guard';
import { samples } from '../guard/geometry';
import type { GuardPage } from '../guard/pdf-ink';
import {
  deformCornerPath,
  previewCorner,
  replayCornerChoices,
  type CornerSelection,
} from './corner';
const p = (x: number, y: number): PtMm => ({ x, y });
describe('elastic local path', () => {
  it('moves a grip on a long segment with compact smooth support and pinned ends', () => {
    const line = [p(0, 0), p(20, 0), p(20, 1), p(0, 1)];
    const bent = deformCornerPath(line, [{ from: p(10, 0), to: p(10, 2), radiusMm: 5 }])!;
    expect(bent).toContainEqual(p(10, 2));
    expect(bent).toContainEqual(p(5, 0));
    expect(bent).toContainEqual(p(15, 0));
    expect(bent[0]).toBe(line[0]);
    expect(bent.slice(-2)).toEqual(line.slice(-2));
    const moves = [
      { from: p(10, 0), to: p(10, 2), radiusMm: 5 },
      { from: p(10, 2), to: p(9, 1), radiusMm: 12 },
    ];
    const twice = deformCornerPath(line, moves);
    expect(twice).toEqual(deformCornerPath(bent, moves.slice(1)));
    expect(twice).toContainEqual(p(9, 1));
  });
  it('rejects a stale grip, an endpoint and invalid coordinates', () => {
    const line = [p(0, 0), p(5, 0)];
    for (const from of [line[0], line[1], p(1, 1), p(Infinity, 0)])
      expect(deformCornerPath(line, [{ from, to: p(3, 1), radiusMm: 2 }])).toBeUndefined();
  });
});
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
describe('checked operator sections', () => {
  it('previews and replays a printed corner assembled across separate PDF pen operations', () => {
    const ring = samples([p(20, 20.8), p(20.8, 20), ...square.slice(1)], 1, true);
    const guard = judged(ring, 'S');
    const candidate = { ...base, outer: ring, guard, cornerBase: { points: ring, guard } };
    const sel = { issue: guard.issues[0].at, pin: square[0], handles: [], printed: true };
    const styles = [...source.styles, { ...source.styles[0], id: 1, dash: null }];
    const paths = [
      [p(20, 33), p(20, 25)],
      [p(20, 24), square[0], p(24, 20)],
      [p(25, 20), p(33, 20)],
    ].map((pts, i) => ({
      ...source.strokes[0],
      id: i,
      style: i === 1 ? 1 : 0,
      src: { file: '0', page: 0, op: i + 10, sub: 0 },
      pts,
    }));
    const pages = (strokes: typeof paths) => [
      {
        ...source,
        styles,
        strokes,
        polygonPaint: { paths: strokes, straight: new Set(strokes.map((s) => s.id)) },
      },
    ];
    const good = preview(candidate, sel, pages(paths));
    expect(good.patch).toContainEqual(square[0]);
    expect(good.strokeCount).toBe(1);
    expect(good.remaining).toBe(0);
    const saved = edit({
      ...sel,
      expectedBaseKey: good.baseKey,
      expectedPatch: good.patch,
      expectedResultPatch: good.patch,
    });
    expect(
      replayCornerChoices(candidate, sheet, set, run, pages(paths), [saved]).operatorCorner,
    ).toEqual(good.points);
    for (const removed of paths) {
      const altered = pages(paths.filter((s) => s !== removed));
      expect(preview(candidate, sel, altered).patch).toBeUndefined();
      expect(
        replayCornerChoices(candidate, sheet, set, run, altered, [saved]).operatorCorner,
      ).toBeUndefined();
    }
  });

  it('saves a dragged corner between repeated size dots only when both rows reach the printed tip', () => {
    const selection = select(false);
    const marks = [
      ...Array.from({ length: 13 }, (_, i) => p(20 + i, 20)),
      ...Array.from({ length: 12 }, (_, i) => p(20, 21 + i)),
    ];
    function dotted(marks: PtMm[]): GuardPage {
      return {
        ...source,
        strokes: [],
        glyphs: marks.map((mark, op) => ({ size: 'S', op, sub: 0, marks: [mark] })),
      };
    }
    const pages = [dotted(marks)];
    const initial = preview(base, selection, pages);
    const draft = {
      ...selection,
      expectedPatch: initial.patch,
      expectedBaseKey: initial.baseKey,
      gestures: [{ from: square[0], to: p(20.04, 20.04), radiusMm: 5 }],
    };
    const accepted = preview(base, draft, pages);
    expect(accepted.error).toBeUndefined();
    expect(accepted.localOnly).toBe(true);
    expect(
      replay([edit({ ...draft, acceptLocal: true, expectedResultPatch: accepted.patch })], pages)
        .operatorSection?.patch,
    ).toEqual(accepted.patch);
    for (const other of [
      marks.filter((m) => m.x !== 24),
      marks.filter((m) => m !== marks[0]),
      [...marks, p(24.05, 20.1)],
    ]) {
      expect(preview(base, draft, [dotted(other)]).error).toContain('leaves the printed stroke');
    }
    expect(
      preview(
        base,
        { ...draft, gestures: [{ from: square[0], to: p(21, 21), radiusMm: 5 }] },
        pages,
      ).error,
    ).toContain('leaves the printed stroke');
  });
  it.each([false, true])(
    'saves only the reviewed section with two faulty corners (printed=%s)',
    (printed) => {
      const pages = [source];
      const selection = { ...select(false), printed };
      const initial = preview(base, selection, pages);
      expect(initial.error).toBeUndefined();
      expect(initial.localOnly).toBe(true);
      const grip = printed ? p(29, 20) : p(28, 20);
      const draft = {
        ...selection,
        expectedPatch: initial.patch,
        expectedBaseKey: initial.baseKey,
        gestures: [{ from: grip, to: p(grip.x, 20.04), radiusMm: 3 }],
      };
      {
        const offAxis = preview(
          base,
          { ...draft, gestures: [{ from: grip, to: p(grip.x, 20.6), radiusMm: 3 }] },
          pages,
        );
        expect(offAxis.error).toContain('leaves the printed stroke');
        expect(offAxis.points).toBeUndefined();
      }
      if (!printed) {
        expect(preview(base, draft, []).error).toContain('leaves the printed stroke');
        const sparse: GuardPage = {
          ...source,
          strokes: [],
          glyphs: selection.handles.map((mark, i) => ({
            size: 'S',
            op: i,
            sub: 0,
            marks: [mark],
          })),
        };
        expect(preview(base, draft, [sparse]).points).toBeUndefined();
      }
      const bent = preview(base, draft, pages);
      expect(bent.error).toBeUndefined();
      expect(bent.patch).toContainEqual(p(grip.x, 20.04));
      const saved = edit({ ...draft, acceptLocal: true, expectedResultPatch: bent.patch });
      const partial = replay([saved], pages);
      expect(partial.operatorSection?.patch).toEqual(bent.patch);
      expect(partial.operatorSection?.points).toEqual(bent.points);
      const output = buildPieceSpecsDetailed({
        sheet,
        set,
        run,
        sizeMap: proposeSizeMap(run, [{ rank: 0, name: 'S', token: 'S', sizeId: 1 }]),
        families: [{ seed: 0, monotone: true, candidates: [partial] }],
        fileAllowance: { meaning: 'cut', allowanceMm: 10, origin: 'operator', evidence: [] },
        pieceOverrides: {},
        operatorGrain: {},
      }).output;
      expect(output.pieces).toEqual([]);
      expect(output.blocked[0]?.reason).toBe('outline-review');
      expect(partial.outer).toBe(damaged);
      expect(partial.operatorCorner).toBeUndefined();
      expect(
        replay([edit({ ...saved, expectedResultPatch: initial.patch })], pages).operatorSection,
      ).toBeUndefined();
      expect(
        replay([edit({ ...saved, expectedBaseKey: 'stale' })], pages).operatorSection,
      ).toBeUndefined();
      expect(
        replay([edit({ ...saved, acceptLocal: false })], pages).operatorCorner,
      ).toBeUndefined();
      const last = select(true);
      last.issue = partial.operatorSection!.guard.issues[0].at;
      const final = preview(partial, last, pages);
      expect(final.error).toBeUndefined();
      expect(final.localOnly).toBeFalsy();
      const finalEdit = edit({
        ...last,
        expectedPatch: final.patch,
        expectedResultPatch: final.patch,
        expectedBaseKey: final.baseKey,
      });
      const complete = replay([saved, finalEdit], pages);
      expect(complete.operatorCorner).toEqual(final.points);
      expect(complete.operatorCorner).toContainEqual(p(grip.x, 20.04));
      expect(complete.operatorSection).toBeUndefined();
      expect(replay([finalEdit], pages).operatorCorner).toBeUndefined();
      expect(replay([], pages).operatorSection).toBeUndefined();
    },
  );
});
