import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceFamily, Sheet, SizeRun } from '../../types';
import { buildPieceSpecsDetailed } from '../../semantics/build';
import { proposeSizeMap } from '../../sizes/map';
import { blockNameOf } from '../../write/plan';
import { samples } from '../guard/geometry';
import { selectPrintedContours } from './select';

const bbox = { minX: 20, minY: 20, maxX: 80, maxY: 60 };
const pts = [
  { x: 20, y: 20 },
  { x: 80, y: 20 },
  { x: 80, y: 60 },
  { x: 20, y: 60 },
];
const sheet: Sheet = {
  id: 0,
  poses: [
    {
      file: '0',
      page: 0,
      widthMm: 100,
      heightMm: 100,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
  ],
  pairs: [],
  bbox,
  missing: [],
  paths: [],
  texts: [],
  rasters: [],
  styles: [],
  warnings: [],
};
const cls = {
  id: 0,
  role: 'size' as const,
  sizeLabel: 'S',
  chains: [0],
  evidence: [],
  confidence: 1,
  totalLengthMm: 200,
};
const set: ChainSet = {
  chains: [{ id: 0, pts, closed: true, style: 0, ranges: [], lengthMm: 200, motif: null }],
  classes: [cls],
  bundles: [],
  orphans: [],
  warnings: [],
  printedInk: [{ classId: 0, lines: [samples(pts, 2, true)] }],
};
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [{ rank: 0, classId: 0, file: null, label: 'S' }],
};
const base: PieceCandidate = {
  seed: 0,
  rank: 0,
  outer: pts,
  walls: [0],
  inside: [],
  textsInside: [],
  outcome: 'closed',
  areaMm2: 2400,
  bbox,
  sourceCoverage: 1,
  p95Mm: 0,
  guard: { status: 'ready', issues: [] },
};
const families: PieceFamily[] = [{ seed: 0, monotone: true, candidates: [base] }];
describe('selecting the printed outline', () => {
  it('restores a corroborated printed turn in a fill and preserves a drawn bevel', () => {
    const point = (x: number, y: number) => ({ x, y });
    const outer = [point(20, 40), point(20, 19.2), point(21, 20), point(40, 20), point(40, 40)];
    const paths = [2, 3, 4].map((length, i) => ({
      id: i,
      style: i,
      closed: false,
      src: { file: '0', page: 0, op: i, sub: 0 },
      pts: [point(20, 20 + length), point(20, 20), point(20 + length, 20)],
    }));
    const styles: Sheet['styles'] = paths.map((p) => ({
      id: p.style,
      fill: false,
      clip: 'c:0,0,100,100',
      dash: null,
      strokeRgb: [0, 0, 0],
      widthMm: 0.3,
      layer: null,
    }));
    const fill: PieceCandidate = {
      ...base,
      outer,
      derived: [],
      guard: { status: 'not-judged', issues: [] },
    };
    const select = (strokes: typeof paths, candidate = fill) =>
      selectPrintedContours(
        [{ ...families[0], candidates: [candidate] }],
        { ...sheet, styles, paths: strokes },
        { ...set, printedInk: [{ classId: 0, lines: [] }] },
        run,
        [],
        [],
        0.3,
        () => {},
      )[0].candidates[0];
    const fixed = select(paths);
    expect(fixed.outer).toEqual([outer[0], point(20, 20), ...outer.slice(2)]);
    expect(fixed.guard?.status).toBe('not-judged');
    expect(fixed.areaMm2).toBe(400);
    expect(select([...paths, { ...paths[0], pts: outer.slice(1, 3) }])).toBe(fill);
    expect(select(paths.slice(1))).toBe(fill);
    const derived: NonNullable<PieceCandidate['derived']> = [
      { kind: 'band-cut', pts: [outer[3], outer[4]] },
    ];
    expect(select(paths, { ...fill, derived }).outer).toEqual(fixed.outer);
    const overlapping = { ...fill, derived: [{ ...derived[0], pts: outer.slice(1, 3) }] };
    expect(select(paths, overlapping)).toBe(overlapping);
    expect(select(paths.map((p) => ({ ...p, src: { ...p.src, page: p.id } })))).toBe(fill);
  });
  it('preserves both material cuts when the fill is already ready', () => {
    const panel: PieceCandidate = {
      ...base,
      liningCut: { cut: pts.slice(1), path: 3, label: 4, side: 1, segment: [pts[1], pts[3]] },
    };
    const [selected] = selectPrintedContours(
      [{ ...families[0], candidates: [panel] }],
      sheet,
      set,
      run,
      [],
      [],
      0.3,
      () => {},
    );
    expect(selected.candidates[0]).toBe(panel);
  });
  it('prefers a ready assembly even if fill was ready, with metrics on the selected ring', () => {
    const [f] = selectPrintedContours(families, sheet, set, run, [], [], 0.3, () => {});
    expect(f.candidates[0]).toMatchObject({
      contourSource: 'printed-marks',
      guard: { status: 'ready' },
      walls: [0],
      sourceCoverage: 1,
    });
    expect(f.candidates[0].areaMm2).toBeCloseTo(2400, 0);
    expect(base.outer).toBe(pts);
  });
  it('keeps an unjudged fill when a held fragment was assembled entirely from outside it', () => {
    const outer = [
      { x: 10, y: 10 },
      { x: 42, y: 10 },
      { x: 42, y: 12 },
      { x: 65, y: 12 },
      { x: 65, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 70 },
      { x: 10, y: 70 },
    ];
    const ink = { ...set, printedInk: [{ classId: 0, lines: [samples(outer, 1, true)] }] };
    const candidate: PieceCandidate = { ...base, guard: { status: 'not-judged', issues: [] } };
    const select = (fill: PieceCandidate) =>
      selectPrintedContours(
        [{ ...families[0], candidates: [fill] }],
        sheet,
        ink,
        run,
        [],
        [],
        0.3,
        () => {},
      )[0].candidates[0];
    expect(select({ ...candidate, outer }).cornerBase?.guard.status).toBe('held');
    expect(select(candidate)).toBe(candidate);
  });
  it('keeps the existing candidate if assembly is unjudged or the operator edited the piece', () => {
    const offSheet = { ...sheet, poses: [] };
    expect(selectPrintedContours(families, offSheet, set, run, [], [], 0.3, () => {})[0]).toBe(
      families[0],
    );
    expect(
      selectPrintedContours(
        families,
        sheet,
        set,
        run,
        [],
        [{ kind: 'reseed', seed: 0, at: pts[0] }],
        0.3,
        () => {},
      )[0],
    ).toBe(families[0]);
  });
});

describe('printed size scope in the pieces step', () => {
  const sizeRun: SizeRun = {
    ...run,
    sizes: ['00', '0', '2', '4'].map((label, rank) => ({ rank, label, file: null, classId: rank })),
  };
  const failed: PieceCandidate = { ...base, outcome: 'leak', outer: [], guard: undefined };
  const family: PieceFamily = {
    ...families[0],
    candidates: sizeRun.sizes.map(({ rank }) => ({ ...(rank === 2 ? base : failed), rank })),
  };
  const ink: ChainSet = {
    ...set,
    printedInk: [{ classId: 2, lines: [samples(pts, 2, true)] }],
    classes: [{ ...cls, id: 2, sizeLabel: '2' }],
  };
  const text = (value: string): Sheet['texts'][number] => ({
    id: 0,
    text: value,
    anchor: pts[0],
    bbox,
    fontSizeMm: 3,
    rotationDeg: 0,
    layer: null,
    src: { file: '0', page: 0, op: 1, sub: 0 },
  });
  const result = (texts: string[], input: PieceFamily[] = [family]) =>
    selectPrintedContours(
      input,
      { ...sheet, texts: texts.map(text) },
      ink,
      sizeRun,
      [],
      [],
      0.3,
      () => {},
    );
  it('uses the printed source ranks and keeps the open size inside the printed range', () => {
    expect(result(['Ladies Sizes 0 to 2'])[0].candidates.map((c) => c.rank)).toEqual([1, 2]);
    expect(result(['SIZE 2'])[0].candidates.map((c) => c.rank)).toEqual([2]);
  });
  it('writes a scoped singleton with its printed size', () => {
    const families = result(['SIZE 2']);
    const sizeMap = proposeSizeMap(
      sizeRun,
      sizeRun.sizes.map((s) => ({
        name: s.label,
        token: s.label,
        sizeId: s.rank + 1,
        rank: s.rank,
      })),
    );
    const { output } = buildPieceSpecsDetailed({
      families,
      sheet,
      set: ink,
      run: sizeRun,
      sizeMap,
      fileAllowance: { meaning: 'cut', allowanceMm: 10, origin: 'operator', evidence: [] },
      pieceOverrides: {
        0: {
          code: 'WB',
          mods: [],
          displayName: 'Waistband',
          nameOrigin: 'operator',
          piecesPerGarment: 1,
          unfoldedFold: false,
          pairHand: null,
        },
      },
      operatorGrain: { 0: { a: { x: 30, y: 40 }, b: { x: 70, y: 40 } } },
    });
    expect(output.blocked).toEqual([]);
    expect(output.pieces.flatMap((p) => p.sizes.map((s) => blockNameOf(p, s)))).toEqual(['WB_2']);
  });
  it('retains the original range on ambiguity, unknown labels or contradictory ready geometry', () => {
    for (const texts of [
      ['SIZE 2', 'SIZE 4'],
      ['SIZE 4'],
      ['Size 10'],
      ['Sizes 2 to 0'],
      ['cut 2'],
    ])
      expect(result(texts)[0].candidates).toHaveLength(4);
    expect(
      result(['SIZE 2'], [family, { ...family, seed: 1 }]).map((f) => f.candidates.length),
    ).toEqual([4, 4]);
  });
});
