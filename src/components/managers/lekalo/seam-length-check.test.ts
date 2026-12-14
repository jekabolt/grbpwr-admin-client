import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import {
  firstMeasuredPiece,
  hasNotchWarning,
  notchLandings,
  repeatedSeamSpans,
  sheetEdgeDistances,
  seamLengthDiagnostics,
  seamLengthOutsideTolerance,
} from './seam-length-check';
import {
  applyShirtCustomSeams,
  resolveSide,
  seamSpanFromSide,
  shirtConstructionFeatures,
  shirtStitchingContour,
} from './sewing';
import {
  stitchLineBoundaryEdit,
  stitchLineChoices,
  suggestSleeveCapRepairs,
} from './seam-length-repairs';
import { applyShirtPieceEdits } from './piece-edits';
import assembly from './assembly.json';
import { applyShirtDrawnMarks } from './pattern-marks';
import {
  planSeamWalk,
  seamWalkContact,
  seamWalkPosition,
  seamWalkSliderPosition,
} from './seam-walk';
import { fittingAssembly } from './fitting-operations';
import { tableStitches } from './sheet-stitch-preview';
import { shirtStitches } from './simulation';
import { checkShirtSize } from './size-range';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import {
  applyWorkspacePattern,
  copyWorkspacePatternPiece,
  withWorkspaceBoundary,
  workspacePatternSchema,
} from './workspace-pieces';

let fixture: ShirtFixture;
it('checks both sides of reversed chains, independent of operation names or A/B order', () => {
  const edge = { ...fixture.seams[0]!, operationNumber: 1 };
  const chain = {
    ...edge,
    id: 'pair',
    operationNumber: 2,
    sideATail: [{ ...edge.sideA, pieceId: 'third' }],
    sideB: { ...edge.sideB, pieceId: 'fourth' },
    sideBTail: [edge.sideB],
  };
  const swap = { ...edge, id: 'swap', operationNumber: 3, sideA: edge.sideB, sideB: edge.sideA };
  const repeats = repeatedSeamSpans([edge, chain, swap]);
  expect(repeats.get(edge.id)).toEqual(new Set([2, 3]));
  expect(repeats.get(chain.id)).toEqual(new Set([1, 3]));
  expect(repeatedSeamSpans([edge, { ...chain, direction: 'same' }]).size).toBe(0);
  expect(repeatedSeamSpans([edge, { ...swap, stitchOn: 'cut' }]).size).toBe(0);
  expect(
    repeatedSeamSpans([edge, { ...swap, sideB: { ...edge.sideA, range: [0, 0.1] } }]).size,
  ).toBe(0);
});

const outline = (height: number) => [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: height },
  { x: 0, y: height },
];

beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000033',
    name: 'Sewing check',
    size: 'M',
  });
  const base = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [
      { id: 'front', name: 'Front', outline: outline(100) },
      { id: 'back', name: 'Back', outline: outline(120) },
    ],
  });
  fixture = applyShirtCustomSeams(base, [
    {
      id: 'side',
      name: 'Side seam',
      direction: 'reversed',
      a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2' },
      b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
    },
  ]);
});

describe('partial sewing edges', () => {
  function example() {
    const seed = fixture.seams[0]!;
    const edgeSections = new Map<
      readonly { x: number; y: number }[],
      { run: string; from: number; to: number; length: number }
    >();
    const side = (pieceId: string, from: number, to: number, run = 'edge') => {
      const fitSewingSamples = [
        { x: from, y: 0 },
        { x: to, y: 0 },
      ];
      edgeSections.set(fitSewingSamples, { run, from, to, length: 100 });
      return { ...seed.sideA, pieceId, fitSewingSamples };
    };
    const seam = {
      ...seed,
      operationNumber: 1,
      proportional: true as const,
      stitchOn: 'sewing' as const,
      direction: 'reversed' as const,
      sideA: side('a', 10, 70),
      sideB: side('b', 80, 20),
    };
    const neighbor = (n: number, start: number, end: number, run?: string) => ({
      ...seam,
      id: String(n),
      operationNumber: n,
      sideA: side('a', start, end, run),
      sideB: side('c', 0, 100),
    });
    const model = {
      ...fixture,
      seams: [seam],
      sheetLayers: {
        lineByPiece: new Map(),
        fabrics: new Map(),
        fusing: [],
        edgeSections,
      },
    };
    return { model, seam, side, neighbor };
  }

  it('uses the nearest active stitch on the same piece and edge, including ties and overlaps', () => {
    const { model, seam, neighbor } = example();
    const omitted = neighbor(2, 70, 76);
    const others = [
      neighbor(3, 0, 12),
      neighbor(7, 95, 98),
      neighbor(6, 90, 75),
      neighbor(4, 75, 96),
      neighbor(5, 70, 80, 'other'),
    ];
    const fit = { ...model, seams: [seam, ...others] };
    expect(sheetEdgeDistances(fit, seam)[0]).toEqual({
      piece: 'a',
      side: 'A',
      before: { mm: 0, seams: [3] },
      after: { mm: 5, seams: [4, 6] },
    });
    expect(sheetEdgeDistances(fit, omitted)).toEqual([]);
    expect(sheetEdgeDistances({ ...fit, seams: [...fit.seams, omitted] }, seam)[0]!.after).toEqual({
      mm: 0,
      seams: [2],
    });
  });

  it('follows chain order and the direction of each walk, including a mirrored interval', () => {
    const { model, seam, side } = example();
    const join = {
      ...seam,
      sideA: { ...seam.sideA, walkBackward: true as const },
      sideB: side('b', 86, 20),
      sideBTail: [{ ...side('c', 4, 72), walkBackward: true as const }],
    };
    const rows = sheetEdgeDistances({ ...model, seams: [join] }, join);
    expect(rows.map((r) => [r.side, r.piece, r.before.mm, r.after.mm])).toEqual([
      ['A', 'a', 30, 10],
      ['B', 'c', 4, 28],
      ['B', 'b', 20, 14],
    ]);
  });

  it('omits full edges, replaced samples, mirrored fold passes and projects without edge data', () => {
    const { model, seam, side } = example();
    const edited = {
      ...seam,
      sideA: side('a', 100, 0),
      sideB: { ...seam.sideB, fitSewingSamples: [...seam.sideB.fitSewingSamples] },
    };
    expect(sheetEdgeDistances({ ...model, seams: [edited] }, edited)).toEqual([]);
    expect(sheetEdgeDistances({ ...model, sheetLayers: undefined }, seam)).toEqual([]);
    const foldPly = pairShirtPatternSeam(model, seam, 10);
    if (foldPly.status !== 'matched') throw Error(foldPly.message);
    const ply = { ...seam, foldPly };
    expect(sheetEdgeDistances({ ...model, seams: [ply] }, seam)).toEqual([]);
  });
});

describe('sewing length check', () => {
  it('accounts for marks at a run end without losing one-sided warnings', () => {
    const seed = fixture.seams[0]!;
    const path = [
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const part = (pieceId: string) => ({
      ...seed.sideA,
      pieceId,
      lengthMm: 100,
      samples: path,
      fitSewingSamples: path,
    });
    const seam = {
      ...seed,
      proportional: true as const,
      direction: 'same' as const,
      stitchOn: 'sewing' as const,
      sideA: part('front'),
      sideATail: [part('next')],
      sideB: part('back'),
      sideBTail: [part('mate')],
    };
    const read = (both: boolean) => {
      const marks = applyShirtDrawnMarks(
        fixture,
        [
          {
            id: 'a',
            pieceId: 'front',
            mode: 'notch' as const,
            points: [],
            edges: ['front:cut:1', 'front:cut:2'] as const,
            edgeFraction: 99.5 / 100,
          },
          {
            id: 'b',
            pieceId: 'back',
            mode: 'notch' as const,
            points: [],
            edges: ['back:cut:1', 'back:cut:2'] as const,
            edgeFraction: 99.5 / 120,
          },
        ].slice(0, both ? 2 : 1),
      );
      const model = { ...marks, seams: [seam], sheetLayers: {} as ShirtFixture['sheetLayers'] };
      return seamLengthDiagnostics(model, fittingAssembly(model, new Set())).measured[0]!;
    };
    const pair = read(true);
    expect(pair.ends).toHaveLength(1);
    expect(pair.ends![0]!.a).toBeCloseTo(0.5, 6);
    expect(pair.ends![0]!.b).toBeCloseTo(0.5, 6);
    expect(pair.passes).toHaveLength(2);
    const single = read(false);
    expect(single.combined).toBeUndefined();
    expect(hasNotchWarning(single, 'mm', 3)).toBe(true);
  });

  it('keeps reversed runs separate in the preview, checks each run and keeps the total length warning', () => {
    const seed = fixture.seams[0]!;
    const part = (pieceId: string, length: number) => {
      const path = [
        { x: 100, y: 0 },
        { x: 100, y: length },
      ];
      return { ...seed.sideA, pieceId, lengthMm: length, samples: path, fitSewingSamples: path };
    };
    const seam = {
      ...seed,
      proportional: true as const,
      stitchOn: 'sewing' as const,
      sideA: part('north', 100),
      sideATail: [part('south', 100)],
      sideB: part('bottom', 102.00001),
      sideBTail: [part('top', 102)],
    };
    const table = { ...fixture, seams: [seam], sheetLayers: {} as ShirtFixture['sheetLayers'] };
    const fit = fittingAssembly(table, new Set());
    const row = seamLengthDiagnostics(table, fit).measured[0]!;
    expect(row.seam).toBe(seam);
    expect(row.passes?.map((p) => [p.a, p.b])).toEqual([
      [100, 102],
      [100, 102.00001],
    ]);
    expect(firstMeasuredPiece(row, 'a')).toBe('north');
    expect(firstMeasuredPiece(row, 'b')).toBe('top');
    expect(row.combined?.a).toBe(200);
    expect(row.combined?.b).toBeCloseTo(204.00001, 6);
    expect(seamLengthOutsideTolerance([row], 'mm', 3)).toEqual([row]);
    const preview = tableStitches(table, fit);
    expect(preview.map((p) => p.sourcePairIndex)).toEqual(preview.map((_, i) => i));
    expect(preview.every((p) => p.seamId === seam.id)).toBe(true);
    const ids = preview.map((p) => p.sideA.pieceId + '/' + p.sideB.pieceId);
    expect(new Set(ids)).toEqual(new Set(['north/top', 'south/bottom']));
    expect(preview.map(({ sideA, sideB }) => [sideA, sideB])).toEqual(
      shirtStitches(fit).map(({ sideA, sideB }) => [sideA, sideB]),
    );
    const skipped = fittingAssembly(table, new Set([seam.id]));
    expect(tableStitches(table, skipped)).toEqual(shirtStitches(table));
    expect(seamLengthDiagnostics(table, skipped).measured[0]!.passes).toBeUndefined();
  });

  it('checks one host length per joined ply, including a notch present only on the second pass', () => {
    const side = fixture.seams[0]!;
    const ply = (pieceId: string, y: number) => ({
      ...side.sideB,
      pieceId,
      fitSewingSamples: [
        { x: 100, y: 0 },
        { x: 100, y },
      ],
    });
    const first = {
      ...side,
      id: 'previous',
      operationNumber: 1,
      proportional: true as const,
      stitchOn: 'sewing' as const,
      sideA: ply('back', 101),
      sideB: ply('lining', 100),
    };
    const join = {
      ...first,
      id: 'unit',
      operationNumber: 2,
      sideA: { ...side.sideA, fitSewingSamples: side.sideA.samples },
      sideB: first.sideA,
      sideBTail: [first.sideB],
    };
    const pattern = applyShirtDrawnMarks({ ...fixture, seams: [first, join] }, [
      {
        id: 'm',
        pieceId: 'back',
        mode: 'notch',
        points: [],
        edges: ['back:cut:1', 'back:cut:2'],
        edgeFraction: 0.2,
      },
    ]);
    const layers = {
      card: {
        operations: [
          { operationNumber: 10, seamKeys: [first.id], outputUnitKey: 'both' },
          { operationNumber: 20, seamKeys: [join.id], inputKeys: ['both'] },
        ],
        seams: [first, join].map((s) => ({ seam_key: s.id, status: 'confirmed' })),
      },
    } as unknown as ShirtFixture['sheetLayers'];
    const model = { ...pattern, sheetLayers: layers };
    const checked = seamLengthDiagnostics(model, fittingAssembly(model, new Set())).measured[1]!;
    expect(checked.seam).toBe(join);
    expect(checked.sides[1]).toHaveLength(2);
    expect(checked.passes?.map((p) => [p.a, p.b])).toEqual([
      [100, 100],
      [100, 101],
    ]);
    expect(checked.differenceMm).toBe(1);
    expect(hasNotchWarning(checked.passes![0]!, 'mm', 3)).toBe(false);
    expect(hasNotchWarning(checked, 'mm', 3)).toBe(true);
    expect(seamLengthOutsideTolerance([checked], 'mm', 0.9)).toEqual([checked]);
    expect(seamLengthOutsideTolerance([checked], '%', 1)).toEqual([]);
    expect(checkShirtSize(model)[1]).toMatchObject({
      lengths: [100, 101],
      lengthDeltaMm: 1,
      lengthIssue: false,
    });
    for (const id of [first.id, join.id]) {
      const held = seamLengthDiagnostics(model, fittingAssembly(model, new Set([id]))).measured[1]!;
      expect(held.passes).toBeUndefined();
      expect(held.b).toBe(201);
    }
  });

  it('measures saved stitch paths instead of remapping the selected cut spans', () => {
    const side = fixture.seams[0]!;
    const stitch = (length: number) => [
      { x: 97, y: 1 },
      { x: 97, y: length + 1 },
    ];
    const seam = {
      ...side,
      stitchOn: 'sewing' as const,
      proportional: true as const,
      sideA: { ...side.sideA, fitSewingSamples: stitch(90) },
      sideB: { ...side.sideB, fitSewingSamples: stitch(91) },
    };
    const review = seamLengthDiagnostics({ ...fixture, seams: [seam] });
    expect(review.measured[0]).toMatchObject({ a: 90, b: 91, differenceMm: 1 });
    expect(review.measured[0]!.sides[0][0]!.samples).toEqual(stitch(90));
    const broken = { ...seam, sideB: { ...seam.sideB, fitSewingSamples: [] } };
    expect(seamLengthDiagnostics({ ...fixture, seams: [broken] }).unavailable).toEqual([broken]);
  });

  it('walks notches on saved paths without changing proportional stitching', () => {
    const side = fixture.seams[0]!;
    const seam = {
      ...side,
      plannedRatio: 1.2,
      stitchOn: 'sewing' as const,
      proportional: true as const,
      sideA: { ...side.sideA, fitSewingSamples: side.sideA.samples },
      sideB: { ...side.sideB, fitSewingSamples: side.sideB.samples },
    };
    const mark = (pieceId: string) => ({
      id: pieceId + '-mark',
      pieceId,
      mode: 'notch' as const,
      points: [],
      edges: [pieceId + ':cut:1', pieceId + ':cut:2'] as const,
      edgeFraction: 0.2,
    });
    const base = { ...fixture, seams: [seam] };
    const marked = applyShirtDrawnMarks(base, [mark('front'), mark('back')]);
    const original = pairShirtPatternSeam(marked, seam, 2);
    const [row] = seamLengthDiagnostics(marked).measured;
    expect(row!.notches?.sections?.map((s) => s.differenceMm)).toEqual([72, -72]);
    const [landing] = notchLandings(marked, row!)!;
    expect(landing!.onB).toBeCloseTo((landing!.a * row!.b) / row!.a, 8);
    expect(landing!.offset).toBeCloseTo(-72, 8);
    expect(notchLandings({ ...marked, seams: [] }, row!)).toBeUndefined();
    expect(
      notchLandings({ ...marked, seams: [{ ...seam, direction: 'same' }] }, row!),
    ).toBeUndefined();
    expect(row!.notches?.canReverse).toBe(false);
    const walk = planSeamWalk(marked, seam);
    expect(walk.status !== 'blocked' && walk.sections.map((s) => s.residualMm)).toEqual([72, -72]);
    expect(pairShirtPatternSeam(marked, seam, 2)).toEqual(original);
    expect(seam.proportional).toBe(true);
    const one = applyShirtDrawnMarks(base, [mark('front')]);
    expect(notchLandings(one, seamLengthDiagnostics(one).measured[0]!)).toBeUndefined();
    expect(seamLengthDiagnostics(one).measured[0]!.notches?.message).toBeTruthy();
    const legacy = { ...seam, sideA: side.sideA };
    expect(
      seamLengthDiagnostics({ ...marked, seams: [legacy] }).measured[0]!.notches,
    ).toBeUndefined();
  });

  it('keeps a mark at the stitch endpoint separate from the next one after reversal', () => {
    const side = fixture.seams[0]!;
    const seam = {
      ...side,
      stitchOn: 'sewing' as const,
      proportional: true as const,
      sideA: { ...side.sideA, fitSewingSamples: side.sideA.samples },
      sideB: {
        ...side.sideB,
        fitSewingSamples: [
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ],
      },
    };
    const marked = applyShirtDrawnMarks(
      { ...fixture, seams: [seam] },
      [0.5, 0.9].map((edgeFraction) => ({
        id: 'm-' + edgeFraction,
        pieceId: 'back',
        mode: 'notch' as const,
        points: [],
        edges: ['back:cut:1', 'back:cut:2'] as const,
        edgeFraction,
      })),
    );
    const before = pairShirtPatternSeam(marked, seam, 1);
    const row = seamLengthDiagnostics(marked).measured[0]!;
    expect(row.positions).toEqual({ a: [], b: [0, 40], joins: [] });
    expect(row.notches).toMatchObject({ countA: 0, countB: 2 });
    expect(hasNotchWarning(row, 'mm', 1)).toBe(true);
    expect(row.notches?.sections).toBeUndefined();
    expect(pairShirtPatternSeam(marked, seam, 1)).toEqual(before);
    const forward = seamLengthDiagnostics({ ...marked, seams: [{ ...seam, direction: 'same' }] });
    expect(forward.measured[0]!.positions?.b).toEqual([60, 100]);
  });

  it('reads consecutive stitch joins in sewing order without inventing a notch match', () => {
    const side = fixture.seams[0]!;
    const part = (pieceId: string, length: number) => ({
      ...side.sideB,
      pieceId,
      fitSewingSamples: [
        { x: 100, y: 0 },
        { x: 100, y: length },
      ],
    });
    const seam = {
      ...side,
      stitchOn: 'sewing' as const,
      proportional: true as const,
      sideA: { ...side.sideA, fitSewingSamples: side.sideA.samples },
      sideB: part('one', 60),
      sideBTail: [part('two', 36), part('three', 24)],
    };
    const marked = applyShirtDrawnMarks({ ...fixture, seams: [seam] }, [
      {
        id: 'm',
        pieceId: 'front',
        mode: 'notch',
        points: [],
        edges: ['front:cut:1', 'front:cut:2'],
        edgeFraction: 0.2,
      },
    ]);
    const before = pairShirtPatternSeam(marked, seam, 1);
    const row = seamLengthDiagnostics(marked).measured[0]!;
    expect(row.positions).toEqual({
      a: [20],
      b: [],
      joins: [
        { side: 'b', from: 'three', to: 'two', a: 20, b: 24 },
        { side: 'b', from: 'two', to: 'one', a: 50, b: 60 },
      ],
    });
    expect(firstMeasuredPiece(row, 'a')).toBe(seam.sideA.pieceId);
    expect(firstMeasuredPiece(row, 'b')).toBe('three');
    expect(firstMeasuredPiece({ ...row, positions: undefined }, 'b')).toBe('one');
    expect(row.notches?.message).toBeTruthy();
    expect(pairShirtPatternSeam(marked, seam, 1)).toEqual(before);
  });

  it('only accepts a declared control mark with a live DXF reference and still checks both intervals', () => {
    const side = fixture.seams[0]!;
    const edge = (pieceId: string, length: number) => ({
      ...side.sideB,
      pieceId,
      fitSewingSamples: [
        { x: 100, y: 0 },
        { x: 100, y: length },
      ],
    });
    const seam = {
      ...side,
      stitchOn: 'sewing' as const,
      proportional: true as const,
      sideA: { ...side.sideA, fitSewingSamples: side.sideA.samples },
      sideB: edge('one', 96),
      sideBTail: [edge('two', 24)],
    };
    const marked = applyShirtDrawnMarks({ ...fixture, seams: [seam] }, [
      {
        id: 'm',
        pieceId: 'front',
        mode: 'notch',
        points: [],
        edges: ['front:cut:1', 'front:cut:2'],
        edgeFraction: 0.2,
      },
    ]);
    const features = shirtConstructionFeatures(marked, 'front')!;
    const read = (active: boolean, enabled: boolean) => {
      const sheetLayers = {
        lineByPiece: new Map(),
        fabrics: new Map(),
        fusing: [],
        edgeSections: new Map([
          [seam.sideA.fitSewingSamples, { run: 'a', length: 100, from: 0, to: 100 }],
        ]),
        card: {
          sheets: [],
          pieces: [],
          operations: [],
          seams: [
            {
              seam_key: seam.id,
              kind: 'composite',
              direction: seam.direction,
              status: 'confirmed',
              side_a: [],
              side_b: [],
              markReferences: enabled ? ['join' as const] : undefined,
            },
          ],
        },
      };
      return seamLengthDiagnostics({ ...marked, sheetLayers }, { seams: active ? [seam] : [] })
        .measured[0]!;
    };
    expect(read(true, true).references).toBeUndefined();
    Object.assign(features.notches[0]!, {
      origin: 'detected',
      markId: undefined,
      authoredGroup: undefined,
    });
    const verified = read(true, true);
    expect(verified.references?.[0]?.kind).toBe('join');
    expect(verified.referenceSections?.map((p) => p.differenceMm)).toEqual([4, 16]);
    expect(hasNotchWarning(verified, 'mm', 3)).toBe(true);
    expect(hasNotchWarning(verified, 'mm', 16)).toBe(false);
    expect(read(false, true).notches?.message).toBeTruthy();
    expect(read(true, false).notches?.message).toBeTruthy();
  });

  it('uses the existing sewing lengths and excludes the exact tolerance', () => {
    const { measured: result } = seamLengthDiagnostics(fixture);
    expect(result).toHaveLength(1);
    expect(result[0]!.a).toBeCloseTo(100);
    expect(result[0]!.b).toBeCloseTo(120);
    expect(result[0]!.differenceMm).toBeCloseTo(20);
    expect(result[0]!.differencePercent).toBeCloseTo(20);
    expect(seamLengthOutsideTolerance(result, 'mm', 3)).toEqual(result);
    expect(seamLengthOutsideTolerance(result, 'mm', 20)).toEqual([]);
    expect(seamLengthOutsideTolerance(result, '%', 20)).toEqual([]);
  });

  it('uses the planned ease, preserves signed misses, and excludes layer guides', () => {
    const seam = fixture.seams[0]!;
    const { measured: result } = seamLengthDiagnostics({
      ...fixture,
      seams: [
        { ...seam, plannedRatio: 1.2 },
        { ...seam, id: 'large', plannedRatio: 1.25 },
        { ...seam, id: 'layer:guide' },
      ],
    });
    expect(result).toHaveLength(2);
    expect(result[0]!.differenceMm).toBeCloseTo(0);
    expect(result[1]!.differenceMm).toBeCloseTo(-5);
    expect(result[1]!.differencePercent).toBeCloseTo(-4);
    expect(seamLengthOutsideTolerance(result, '%', 3).map(({ seam }) => seam.id)).toEqual([
      'large',
    ]);
  });
  it('finds section errors hidden by matching total lengths and suggests the direction that fits', () => {
    const seam = fixture.seams[0]!;
    const one = { ...fixture, seams: [{ ...seam, plannedRatio: 1.2 }] };
    const marked = applyShirtDrawnMarks(one, [
      {
        id: 'front-mark',
        pieceId: 'front',
        mode: 'notch',
        points: [],
        edges: ['front:cut:1', 'front:cut:2'],
        edgeFraction: 0.2,
      },
      {
        id: 'back-mark',
        pieceId: 'back',
        mode: 'notch',
        points: [],
        edges: ['back:cut:1', 'back:cut:2'],
        edgeFraction: 0.2,
      },
    ]);
    const { measured } = seamLengthDiagnostics(marked);
    expect(seamLengthOutsideTolerance(measured, 'mm', 3)).toEqual([]);
    const diagnostic = measured[0]!;
    expect(hasNotchWarning(diagnostic, 'mm', 3)).toBe(true);
    expect(diagnostic.notches?.sections?.map(({ differenceMm }) => differenceMm)).toEqual([
      72, -72,
    ]);
    expect(diagnostic.notches?.opposite?.map(({ differenceMm }) => differenceMm)).toEqual([0, 0]);
    expect(diagnostic.notches?.canReverse).toBe(true);
    const attached = applyShirtCustomSeams(marked, [
      {
        id: 'adjacent',
        name: 'Adjacent seam',
        direction: 'same',
        a: { pieceId: 'front', from: 'front:cut:0', to: 'front:cut:1' },
        b: { pieceId: 'back', from: 'back:cut:0', to: 'back:cut:1' },
      },
    ]);
    expect(seamLengthDiagnostics(attached).measured[0]!.notches?.canReverse).toBe(false);

    const accepted: ShirtFixture = {
      ...marked,
      seams: marked.seams.map((operation) => ({
        ...operation,
        direction: 'same',
        notchSections: true,
      })),
    };
    const plan = prepareFashionCraftInput(accepted, initialFashionCraftPlacements(accepted), {
      bodyPositionsM: new Float32Array(48),
      bodyTriangles: new Uint32Array(12),
    });
    const stitch = plan.seams[0]!;
    expect(stitch.chainMetrics).toBeDefined();
    expect(
      stitch.pairs.some(
        ([a, b]) =>
          Math.abs(plan.vertices[a]!.flat[1] - 0.02) < 1e-8 &&
          Math.abs(plan.vertices[b]!.flat[1] - 0.024) < 1e-8,
      ),
    ).toBe(true);
  });

  it('uses the same stitch line before and after a saved resize', () => {
    const square = outline(100);
    const inner = [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ];
    const state = {
      removed: [],
      pieces: [
        { id: 'reference', name: 'Reference', outline: square, sewing: inner },
        {
          id: 'target',
          name: 'Target',
          outline: square,
          unverifiedStitchContour: true as const,
          features: {
            ...shirtConstructionFeatures(fixture, 'front')!,
            internal: [
              {
                kind: 'internal' as const,
                closed: false,
                pts: inner.slice(0, 3),
                origin: 'detected' as const,
                ranges: [],
                confidence: 1,
              },
            ],
          },
        },
      ],
    };
    const source = applyWorkspacePattern(fixture, state);
    const choices = stitchLineChoices(source, 'target');
    expect(choices.map(({ label }) => label)).toEqual([
      'reference · matching cut and DXF fragments',
    ]);
    const selected = withWorkspaceBoundary(
      state,
      source,
      stitchLineBoundaryEdit('target', choices[0]!),
    );
    const edits = { target: { widthMm: 80, heightMm: 80, name: 'Target', moves: [] } };
    const reopen = workspacePatternSchema.parse(JSON.parse(JSON.stringify(selected)));
    const repaired = applyShirtPieceEdits(applyWorkspacePattern(fixture, reopen), edits);
    const sewing = shirtStitchingContour(repaired, 'target')!;
    expect(
      Math.max(...sewing.map(({ x }) => x)) - Math.min(...sewing.map(({ x }) => x)),
    ).toBeCloseTo(64);
    const preview = applyShirtPieceEdits(applyWorkspacePattern(fixture, selected), edits);
    expect(shirtStitchingContour(preview, 'target')).toEqual(sewing);
  });

  it.each([
    'fragment',
    'competing insets',
    'closed and fragmented insets',
    'an inset crossing the cut',
    'a self-crossing inset',
    'an open stitch contour',
  ] as const)('holds DXF sewing when the stitch line has %s', async (mode) => {
    const rectangle = (inset: number) => [
      [inset, inset],
      [100 - inset, inset],
      [100 - inset, 100 - inset],
      [inset, 100 - inset],
    ];
    const ring = (layer: number, points: number[][], closed = true) => [
      0,
      'LWPOLYLINE',
      8,
      layer,
      90,
      points.length,
      70,
      closed ? 1 : 0,
      ...points.flatMap(([x, y]) => [10, x, 20, y]),
    ];
    const crossing = mode === 'an inset crossing the cut';
    const cut = crossing
      ? [
          [0, 0],
          [100, 0],
          [100, 100],
          [60, 100],
          [60, 40],
          [40, 40],
          [40, 100],
          [0, 100],
        ]
      : rectangle(0);
    const inner = rectangle(10);
    const internals = {
      fragment: ring(8, inner.slice(0, 3), false),
      'competing insets': [...ring(8, rectangle(5)), ...ring(8, inner)],
      'closed and fragmented insets': [
        ...ring(8, rectangle(5)),
        ...ring(8, inner.slice(0, 3), false),
        ...ring(8, [inner[2]!, inner[3]!, inner[0]!], false),
      ],
      'an inset crossing the cut': ring(8, rectangle(5)),
      'a self-crossing inset': ring(8, [
        [5, 5],
        [95, 5],
        [95, 95],
        [5, 95],
        [5, 20],
        [25, 40],
        [25, 20],
        [10, 40],
      ]),
      'an open stitch contour': [],
    }[mode];
    const labelled =
      mode === 'an open stitch contour' ? ring(14, inner.slice(0, 3), false) : ring(14, cut);
    const dxf = [
      0,
      'SECTION',
      2,
      'HEADER',
      9,
      '$INSUNITS',
      70,
      4,
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'BLOCKS',
      0,
      'BLOCK',
      8,
      0,
      2,
      'Panel',
      70,
      0,
      10,
      0,
      20,
      0,
      30,
      0,
      3,
      'Panel',
      ...ring(1, cut),
      ...labelled,
      ...internals,
      0,
      'ENDBLK',
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'ENTITIES',
      0,
      'INSERT',
      8,
      0,
      2,
      'Panel',
      10,
      0,
      20,
      0,
      30,
      0,
      0,
      'ENDSEC',
      0,
      'EOF',
      '',
    ].join('\n');
    const imported = await prepareLekaloShirtFixture(
      new TextEncoder().encode(dxf).buffer,
      'uncertain.dxf',
    );
    expect(imported.unverifiedStitchContours).toEqual(new Set(['Panel']));
    const twoPieces = applyWorkspacePattern(imported, {
      removed: [],
      pieces: [{ id: 'back', name: 'Back', outline: outline(100) }],
    });
    const sewn = applyShirtCustomSeams(twoPieces, [
      {
        id: 'join',
        name: 'Join',
        direction: 'same',
        a: { pieceId: 'Panel', from: 'Panel:cut:1', to: 'Panel:cut:2' },
        b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
      },
    ]);
    expect(seamLengthDiagnostics(sewn)).toMatchObject({
      measured: [],
      unavailable: [{ id: 'join' }],
      unverifiedPieces: ['Panel'],
    });
    const mannequin = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const placements = initialFashionCraftPlacements(sewn);
    expect(() => prepareFashionCraftInput(sewn, placements, mannequin)).toThrow(
      /Verify the stitch line for Panel/,
    );
    const explicitCut: ShirtFixture = {
      ...sewn,
      seams: sewn.seams.map((seam) => ({ ...seam, stitchOn: 'cut' })),
    };
    expect(prepareFashionCraftInput(explicitCut, placements, mannequin).seams).toHaveLength(1);
    const copy = copyWorkspacePatternPiece(sewn, 'Panel', 'Panel copy', 'x');
    const geometry = workspacePatternSchema.parse({
      removed: ['Panel'],
      pieces: [copy, { id: 'back', name: 'Back', outline: outline(100) }],
    });
    const copied = applyWorkspacePattern(imported, geometry);
    const copiedJoin = applyShirtCustomSeams(copied, [
      {
        id: 'copy',
        name: 'Copy join',
        direction: 'same',
        a: { pieceId: copy.id, from: `${copy.id}:cut:1`, to: `${copy.id}:cut:2` },
        b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
      },
    ]);
    expect(seamLengthDiagnostics(copiedJoin).unverifiedPieces).toEqual(['Panel copy']);
  });
});

it.skipIf(!process.env.LEKALO_SHIRT_TEST_DXF)(
  'aligns the front and back sleeve-cap spans with their native DXF notches',
  async () => {
    const bytes = await readFile(process.env.LEKALO_SHIRT_TEST_DXF!);
    const imported = await prepareLekaloShirtFixture(Uint8Array.from(bytes).buffer);
    for (const piece of imported.pieces) {
      expect(shirtConstructionFeatures(imported, piece.pieceId)?.seamAllowance).toBeDefined();
    }
    const { measured, unavailable } = seamLengthDiagnostics(imported);
    expect(unavailable).toEqual([]);
    expect(measured).toHaveLength(20);
    const lengths = (name: string) => measured.find(({ seam }) => seam.name === name)!;
    for (const name of ['Right shoulder', 'Left shoulder', 'Yoke facing right shoulder']) {
      expect(lengths(name).a).toBeCloseTo(170, 2);
      expect(lengths(name).b).toBeCloseTo(170, 2);
    }
    const raw = lengths('Back yoke');
    expect(Math.abs(raw.a - raw.b)).toBeGreaterThan(0.02 * Math.min(raw.a, raw.b));
    const folded = applyShirtDrawnMarks(
      imported,
      assembly.patternMarks as Parameters<typeof applyShirtDrawnMarks>[1],
    );
    const sewn = seamLengthDiagnostics(folded).measured.find(
      ({ seam }) => seam.id === raw.seam.id,
    )!;
    expect(Math.abs(sewn.a - sewn.b)).toBeLessThan(0.3);
    const reset = seamLengthDiagnostics(applyShirtDrawnMarks(folded, [])).measured.find(
      ({ seam }) => seam.id === raw.seam.id,
    )!;
    expect([reset.a, reset.b]).toEqual([raw.a, raw.b]);
    const neckline = lengths('Neckline 2');
    expect(neckline.seam.sideA.vertexIds[0]).toBe('CLR_3:cut:143');
    expect(neckline.seam.sideA.vertexIds.at(-1)).toBe('CLR_3:cut:273');
    expect(Math.abs(neckline.a - neckline.b)).toBeLessThan(0.5);
    for (const name of ['Neckline 1', 'Neckline 3']) {
      const match = pairShirtPatternSeam(imported, lengths(name).seam, 14);
      expect(match.status).toBe('matched');
      if (match.status === 'matched')
        expect(match.pairs.filter(({ notch }) => notch)).toHaveLength(1);
    }
    for (const {
      frontName,
      yokeName,
      backName,
      sleeveId,
      crown,
      junction,
      frontStartsAtShoulder,
    } of [
      {
        frontName: 'R armhole 1',
        yokeName: 'R armhole 2',
        backName: 'R armhole 3',
        sleeveId: 'SL_R',
        crown: 236,
        junction: 143,
        frontStartsAtShoulder: true,
      },
      {
        frontName: 'L armhole 3',
        yokeName: 'L armhole 2',
        backName: 'L armhole 1',
        sleeveId: 'SL_L',
        crown: 245,
        junction: 338,
        frontStartsAtShoulder: false,
      },
    ]) {
      const front = lengths(frontName).seam;
      const yoke = lengths(yokeName).seam;
      const back = lengths(backName).seam;
      const sourceMarks = shirtConstructionFeatures(imported, sleeveId)!.notches;
      const stops = (span: typeof front.sideA) =>
        [
          [span.vertexIds[0], span.samples[0]],
          [span.vertexIds.at(-1), span.samples.at(-1)],
        ] as const;
      const assertSharedNotch = (
        first: typeof front.sideA,
        second: typeof front.sideA,
        index: number,
      ) => {
        const id = `${sleeveId}:cut:${index}`;
        const from = stops(first).find(([key]) => key === id);
        const to = stops(second).find(([key]) => key === id);
        expect(from).toBeDefined();
        expect(to).toEqual(from);
        expect(sourceMarks).toEqual(
          expect.arrayContaining([expect.objectContaining({ at: from![1] })]),
        );
      };
      assertSharedNotch(front.sideA, yoke.sideA, crown);
      assertSharedNotch(yoke.sideA, back.sideA, junction);
      expect(shirtStitchingContour(imported, sleeveId)).toBeDefined();
      for (const name of [frontName, yokeName, backName]) {
        expect(Math.abs(lengths(name).differenceMm)).toBeLessThan(0.35);
      }
      const plan = pairShirtPatternSeam(imported, front, 14);
      expect(plan.status).toBe('matched');
      if (plan.status !== 'matched') throw new Error(plan.message);
      const knots = plan.pairs.filter(({ notch }) => notch);
      expect(knots).toHaveLength(1);
      const [a, b] = [knots[0]!.a.arcMm, knots[0]!.b.arcMm];
      expect(Math.abs(a - b)).toBeLessThan(1.1);
      expect(Math.abs(lengths(frontName).a - a - (lengths(frontName).b - b))).toBeLessThan(1.1);
      // The end near the neckline is the shoulder, on both pieces of the sewn front.
      const shoulder = stops(front.sideA)[frontStartsAtShoulder ? 0 : 1];
      expect(shoulder[0]).toBe(`${sleeveId}:cut:${crown}`);
      expect(front.direction).toBe('same');
    }
    const previous = new Map(
      assembly.seams.map(({ id, previousSleeveSpans }) => [id, previousSleeveSpans?.[0]]),
    );
    const swapped = {
      ...folded,
      seams: folded.seams.map((operation) => {
        const old = previous.get(operation.id);
        if (!old) return operation;
        const { pieceId } = operation.sideA;
        return {
          ...operation,
          direction: 'reversed' as const,
          sideA: resolveSide(imported, {
            pieceId,
            from: `${pieceId}:cut:${old[0]}`,
            to: `${pieceId}:cut:${old[1]}`,
          }),
        };
      }),
    };
    const suggestions = suggestSleeveCapRepairs(swapped, seamLengthDiagnostics(swapped).measured);
    expect(suggestions.map(({ pieceId }) => pieceId)).toEqual(['SL_R', 'SL_L']);
    expect(
      suggestions.every(({ worstBefore, worstAfter }) => worstBefore > 48 && worstAfter < 1.1),
    ).toBe(true);
    const repaired = applyShirtCustomSeams(
      swapped,
      suggestions.flatMap(({ seams }) =>
        seams.map((operation) => ({
          id: operation.id,
          name: operation.name,
          direction: operation.direction,
          notchSections: operation.notchSections,
          a: seamSpanFromSide(operation.sideA),
          b: seamSpanFromSide(operation.sideB),
          replaceBaseSpans: true as const,
        })),
      ),
    );
    expect(repaired.seams.map(({ id, operationNumber }) => [id, operationNumber])).toEqual(
      imported.seams.map(({ id, operationNumber }) => [id, operationNumber]),
    );
    const repairedRows = seamLengthDiagnostics(repaired).measured;
    expect(
      repairedRows.every((row) => Math.abs(row.differenceMm) < 3 && !hasNotchWarning(row, 'mm', 3)),
    ).toBe(true);
    expect(suggestSleeveCapRepairs(repaired, repairedRows)).toEqual([]);

    const original = lengths('R armhole 1').seam;
    const wrongFlank = resolveSide(imported, {
      pieceId: 'SL_R',
      from: 'SL_R:cut:1',
      to: 'SL_R:cut:236',
    });
    const broken = seamLengthDiagnostics({
      ...imported,
      seams: [{ ...original, direction: 'reversed', sideA: wrongFlank }],
    }).measured[0]!;
    expect(Math.abs(broken.differenceMm)).toBeLessThan(9);
    expect(hasNotchWarning(broken, 'mm', 10)).toBe(true);
    expect(Math.abs(broken.notches!.sections![0]!.differenceMm)).toBeGreaterThan(48);

    const savedEdit = {
      id: original.id,
      name: original.name,
      a: { pieceId: 'SL_R', from: 'SL_R:cut:1', to: 'SL_R:cut:224.476670066' },
      b: seamSpanFromSide(original.sideB),
      direction: 'reversed' as const,
      preserveBaseGeometry: true as const,
      pressFlat: true as const,
    };
    const edited = applyShirtCustomSeams(imported, [savedEdit]).seams.find(
      ({ id }) => id === original.id,
    )!;
    expect(edited).toMatchObject({
      sideA: original.sideA,
      direction: 'same',
      notchSections: true,
      pressFlat: true,
    });
    const newOverride = { ...savedEdit, a: seamSpanFromSide(original.sideA) };
    expect(
      applyShirtCustomSeams(imported, [newOverride]).seams.find(({ id }) => id === original.id),
    ).toMatchObject({ direction: 'reversed', notchSections: true });
  },
);

describe('walk selected seam', () => {
  it('uses the same signed notch sections as Check lengths and follows the saved reversal', () => {
    const marked = applyShirtDrawnMarks(fixture, [
      {
        id: 'nf',
        pieceId: 'front',
        mode: 'notch',
        edges: ['front:cut:1', 'front:cut:2'],
        edgeFraction: 0.3,
        points: [],
      },
      {
        id: 'nb',
        pieceId: 'back',
        mode: 'notch',
        edges: ['back:cut:1', 'back:cut:2'],
        edgeFraction: 0.8,
        points: [],
      },
    ]);
    const seam = marked.seams[0]!;
    const walk = planSeamWalk(marked, seam);
    expect(walk.status).toBe('ready');
    if (walk.status !== 'ready') return;
    expect(walk.sections).toHaveLength(2);
    const stop = walk.stops[1]!;
    expect(stop.progress).toBeCloseTo((30 + 24) / 220);
    expect(stop.notch).toMatchObject({
      a: { pieceId: 'front', point: { y: 30 } },
      b: { pieceId: 'back', point: { y: 96 } },
    });
    expect(seamWalkSliderPosition(walk, stop.progress)).toBe(1);
    expect(seamWalkSliderPosition(walk, stop.progress / 2)).toBeCloseTo(0.5);
    expect(seamWalkSliderPosition(walk, (1 + stop.progress) / 2)).toBeCloseTo(1.5);
    const diagnostic = seamLengthDiagnostics(marked).measured[0]!;
    for (const [i, section] of walk.sections.entries()) {
      const expected = diagnostic.notches!.sections![i]!;
      expect(section.aMm).toBeCloseTo(expected.a, 8);
      expect(section.bMm).toBeCloseTo(expected.b, 8);
      expect(section.deltaMm).toBeCloseTo(expected.differenceMm, 8);
    }
    expect(walk.sections[0]!.deltaMm).toBeCloseTo(-6, 8);
    expect(walk.sections[1]!.deltaMm).toBeCloseTo(26, 8);
    const atNotch = seamWalkPosition(walk, 1);
    expect(seamWalkContact(atNotch.section.a, atNotch.fraction)?.at.y).toBeCloseTo(30);
    expect(seamWalkContact(atNotch.section.b, atNotch.fraction)?.at.y).toBeCloseTo(96);
  });

  it('shows why a stop cannot be matched when one side has an extra notch', () => {
    const marked = applyShirtDrawnMarks(fixture, [
      {
        id: 'extra',
        pieceId: 'front',
        mode: 'notch',
        edges: ['front:cut:1', 'front:cut:2'],
        edgeFraction: 0.4,
        points: [],
      },
    ]);
    expect(planSeamWalk(marked, marked.seams[0]!)).toMatchObject({
      status: 'blocked',
      message: expect.stringContaining('different numbers'),
    });
  });
});
