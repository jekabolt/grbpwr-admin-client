import { expect, it, vi } from 'vitest';
import { stationLayout } from './station-table';
import { createPatternImportDxfPhaseECadTablePieceLayoutSessionV1 as createLayout } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { readShirtDraftProject } from './draft-project';
import { prepareDrawingEdit } from './linked-drawing';
import { sizeRangeArchiveSchema } from './grading/grade-archive';
import {
  makeShirtProjectDownload,
  parseShirtProject,
  readShirtProjectArchive,
  type ShirtProjectState,
} from './export-project';
import { dist } from 'lib/grade-map/geom';
import {
  applyShirtDrawnMarks,
  markPath,
  patternBindingDependsOn,
  patternMarkControls,
  patternMarksKey,
  readPatternMarks,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';
import {
  applyPointLineBindings,
  boundaryReferenceOptions,
  pointLineBindingsSchema,
  type PointLineBinding,
} from './point-line-binding';
import { landmarkLines, landmarkReview } from './grading/internal-landmark';
import { internalRulers } from './grading/internal-ruler';
import { gradeArtwork } from './grading/layers';
import { unstacked } from './grading/stack';
import {
  applyWorkspacePattern,
  withWorkspaceBoundary,
  type WorkspacePatternGeometry,
} from './workspace-pieces';

const pieceId = 'panel';
const panel: WorkspacePatternGeometry = {
  removed: [],
  pieces: [
    {
      id: pieceId,
      name: 'Front',
      outline: [
        { x: 0, y: 0 },
        { x: 150, y: 0 },
        { x: 150, y: 100 },
        { x: 0, y: 100 },
      ],
    },
  ],
};

async function pattern() {
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Point links',
    size: 'M',
  });
  const fixture = applyWorkspacePattern(draft.fixture, panel);
  const piece = fixture.tableProjection.pieces.find((piece) => piece.pieceId === pieceId)!;
  const cut = piece.contours.find(({ role }) => role === 'cut-boundary')!;
  return { draft, fixture, cut };
}

it('aligns a temporary pair without moving or rotating any source piece', async () => {
  const { draft } = await pattern();
  const { tableProjection } = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: [...panel.pieces, { ...panel.pieces[0]!, id: 'yoke', name: 'Yoke' }],
  });
  const source = createLayout(tableProjection.pieces);
  const layout = {
    ...source,
    pieces: source.pieces.map((p) => ({ ...p, rotationDegrees: 90, offsetMm: { x: 800, y: 200 } })),
  };
  const snapshot = JSON.stringify(layout);
  const preview = stationLayout(layout, 'yoke', pieceId)!;
  const [a, b] = preview.layout.pieces;
  expect(preview.layout.pieces.map((p) => p.identity.pieceId)).toEqual(['yoke', pieceId]);
  expect(a!.sourceBounds.maxY + a!.offsetMm.y).toBeCloseTo(b!.sourceBounds.maxY + b!.offsetMm.y);
  expect(a!.sourceBounds.maxX + a!.offsetMm.x).toBeLessThan(b!.sourceBounds.minX + b!.offsetMm.x);
  expect(preview.layout.pieces.every((p) => p.rotationDegrees === 0)).toBe(true);
  const one = stationLayout(layout, 'yoke', pieceId, pieceId)!;
  expect(one.layout.selectedPieceKeys).toEqual([b!.identity.key]);
  expect(one.bounds.minX).toBeGreaterThan(preview.bounds.minX);
  expect(stationLayout(layout, 'missing', pieceId)).toBeUndefined();
  expect(JSON.stringify(layout)).toBe(snapshot);
});

it('keeps a pair atomic on unequal edges with different origins', async () => {
  const { draft } = await pattern();
  const fixture = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: [...panel.pieces, { ...panel.pieces[0]!, id: 'yoke', name: 'Yoke' }],
  });
  const mark = (id: string, length: number, value: number): PatternMark => ({
    id,
    pieceId: id,
    mode: 'drill',
    points: [{ x: 0.1, y: 0.1 }],
    stationPair: { group: 'balance', kind: 'balance', slot: 0 },
    pointBindings: [
      {
        index: 0,
        reference: boundaryReferenceOptions(fixture, id).find(
          (edge) => edge.lengthMm === length && edge.reference.role === 'cut-boundary',
        )!.reference,
        station: { unit: 'mm', value },
        fromEnd: id === 'yoke' ? true : undefined,
        offsetMm: 0,
      },
    ],
  });
  const front = mark(pieceId, 150, 40);
  const back = mark('yoke', 100, 40);
  const saved = [front, back];
  const edit = (changes: PatternMark[]) => prepareDrawingEdit(fixture, saved, changes);
  const orient = { group: 'balance', ends: new Map([['yoke', false]]) };
  const reverse = (m: PatternMark): PatternMark => ({
    ...m,
    pointBindings: [{ ...m.pointBindings![0]!, fromEnd: undefined }],
  });
  expect(() => edit([front, reverse(back)])).toThrow(/Disconnect/);
  expect(prepareDrawingEdit(fixture, saved, [mark(pieceId, 150, 60), back], orient)).toEqual([
    mark(pieceId, 150, 60),
    reverse(mark('yoke', 100, 60)),
  ]);
  expect(() => prepareDrawingEdit(fixture, saved, saved, { ...orient, group: 'other' })).toThrow(
    /changed/,
  );
  expect(() => prepareDrawingEdit(fixture, saved, [mark(pieceId, 150, 101), back], orient)).toThrow(
    /too short/,
  );
  const second = (m: PatternMark): PatternMark => ({
    ...m,
    id: m.id + '2',
    stationPair: { ...m.stationPair!, slot: 1 },
  });
  const row = [...saved, second(mark(pieceId, 150, 80)), second(mark('yoke', 100, 80))];
  const changedRow = prepareDrawingEdit(fixture, row, row, orient);
  expect(changedRow).toEqual([front, reverse(back), row[2], reverse(row[3]!)]);
  expect(() =>
    prepareDrawingEdit(fixture, row, [mark(pieceId, 150, 85), ...row.slice(1)], orient),
  ).toThrow(/order/);
  expect(edit([mark(pieceId, 150, 60), back])).toEqual([
    mark(pieceId, 150, 60),
    mark('yoke', 100, 60),
  ]);
  expect(edit([front, mark('yoke', 100, 35)])[0]).toEqual(mark(pieceId, 150, 35));
  expect(() => edit([mark(pieceId, 150, 120), back])).toThrow(/too short/);
  expect(() => edit([mark(pieceId, 150, 60), mark('yoke', 100, 35)])).toThrow(/Conflicting/);
  expect(() => edit([front])).toThrow(/Disconnect/);
  expect(() => edit([front, { ...back, stationPair: undefined }])).toThrow(/incomplete/);
  const unpaired = saved.map((m) => ({ ...m, stationPair: undefined }));
  expect(edit(unpaired)).toEqual(unpaired);
  expect(saved).toEqual([mark(pieceId, 150, 40), mark('yoke', 100, 40)]);
});

it('keeps the fixed line length and direction when measured from either end of a turning guide', () => {
  const rail = [
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 50, y: 100 },
  ];
  const points = [
    { x: 0, y: 0 },
    { x: 18, y: 24 },
  ];
  const rule: PointLineBinding = {
    reference: { kind: 'mark', markId: 'guide' },
    index: 1,
    translate: true,
    station: { unit: 'mm', value: 100 },
    offsetMm: 0,
    direction: 'tangent',
  };
  const apply = (change: Partial<PointLineBinding>) =>
    applyPointLineBindings(points, pointLineBindingsSchema.parse([{ ...rule, ...change }]), () => ({
      points: rail,
    })).points;
  expect(apply({})).toEqual([
    { x: 50, y: 80 },
    { x: 50, y: 50 },
  ]);
  expect(apply({ fromEnd: true, station: { unit: 'mm', value: 50 } })).toEqual(apply({}));
  expect(apply({ index: 0, direction: 'parallel', offsetMm: 10 })).toEqual([
    { x: 40, y: 50 },
    { x: 40, y: 80 },
  ]);
  expect(apply({ direction: 'perpendicular', reverseDirection: true })).toEqual([
    { x: 80, y: 50 },
    { x: 50, y: 50 },
  ]);
  const [tip, origin] = apply({ station: { unit: 'mm', value: 50 } });
  expect(tip!.x - origin!.x).toBeCloseTo(tip!.y - origin!.y, 7);
  expect(dist(tip!, origin!)).toBeCloseTo(30, 7);
  for (const extra of [
    { translate: undefined },
    { offsetMm: 1 },
    { index: 2 },
    { direction: undefined, reverseDirection: true },
    { level: { reference: { kind: 'mark', markId: 'other' }, dropMm: 10 } },
  ])
    expect(pointLineBindingsSchema.safeParse([{ ...rule, ...extra }]).success).toBe(false);
});

it('keeps millimetre offset after moving a boundary and distinguishes relative and fixed stations', async () => {
  const { draft, fixture, cut } = await pattern();
  const options = boundaryReferenceOptions(fixture, pieceId);
  const edge = options.find(
    ({ reference }) =>
      reference.role === cut.role &&
      reference.from === cut.vertices[1]?.vertexId &&
      reference.to === cut.vertices[2]?.vertexId,
  )!;
  const rule: PointLineBinding = {
    index: 0,
    reference: edge.reference,
    station: { unit: 'ratio', value: 0.5 },
    offsetMm: 25,
  };
  const makePoint = (id: string, station: PointLineBinding['station']): PatternMark => ({
    id,
    pieceId,
    mode: 'drill',
    placementKind: 'landmark',
    points: [{ x: 0.2, y: 0.2 }],
    pointBindings: [{ ...rule, station }],
  });
  const ratio = makePoint('halfway', rule.station);
  const fixed = makePoint('fixed', { unit: 'mm', value: 30 });
  const savedMarks = [ratio, { ...fixed, beginsOnEdge: true }];
  vi.stubGlobal('localStorage', {
    getItem: (key: string) =>
      key === patternMarksKey(fixture) ? JSON.stringify(savedMarks) : null,
  });
  try {
    expect(readPatternMarks(fixture)).toEqual(savedMarks);
  } finally {
    vi.unstubAllGlobals();
  }
  const initial = applyShirtDrawnMarks(fixture, [ratio, fixed]);
  expect(markPath(initial, ratio)).toEqual([{ x: 125, y: 50 }]);
  expect(markPath(initial, fixed)).toEqual([{ x: 125, y: 30 }]);
  const geometry = withWorkspaceBoundary(panel, fixture, {
    pieceId,
    role: 'cut-boundary',
    points: [
      { x: 0, y: 0 },
      { x: 170, y: 0 },
      { x: 170, y: 120 },
      { x: 0, y: 120 },
    ],
    vertexIds: cut.vertices.map(({ vertexId }) => vertexId),
  });
  const edited = applyShirtDrawnMarks(applyWorkspacePattern(draft.fixture, geometry), [
    ratio,
    fixed,
  ]);
  expect(markPath(edited, ratio)).toEqual([{ x: 145, y: 60 }]);
  expect(markPath(edited, fixed)).toEqual([{ x: 145, y: 30 }]);
  expect(patternMarkControls(edited, ratio).results[0]?.geometry?.lengthMm).toBe(120);

  const { blob } = await makeShirtProjectDownload(edited, draft.source, {
    placements: edited.pieces.map(
      ({ pieceId: id, positionM, sourceCenterMm }) =>
        ({
          pieceId: id,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        }) satisfies ShirtProjectState['placements'][number],
    ),
    patternMarks: [ratio, fixed],
    editable: { draftName: 'Point links', geometry, edits: {}, seams: [] },
  });
  const archive = await readShirtProjectArchive(new File([blob], 'point-links.zip'));
  // A drill cannot rotate, and the two-guide construction requires distinct lines.
  for (const extra of [
    { translate: true, direction: 'parallel', reverseDirection: true },
    { level: { reference: rule.reference, dropMm: 10 } },
  ]) {
    const linked = { ...fixed, pointBindings: [{ ...rule, ...extra }] };
    expect(() => parseShirtProject({ ...archive.project, patternMarks: [linked] })).toThrow(
      /unsupported point constraint/i,
    );
    expect(() =>
      sizeRangeArchiveSchema.parse({
        base: 'M',
        rows: [],
        construction: [{ size: 'L', sha256: '0'.repeat(64), marks: [linked] }],
      }),
    ).toThrow(/unsupported point constraint/i);
  }
  expect(archive.project.patternMarks?.map(({ pointBindings }) => pointBindings)).toEqual([
    ratio.pointBindings,
    fixed.pointBindings,
  ]);
  const restored = applyShirtDrawnMarks(
    applyWorkspacePattern(draft.fixture, archive.editable.geometry),
    archive.project.patternMarks!,
  );
  expect(markPath(restored, archive.project.patternMarks![0]!)).toEqual(markPath(edited, ratio));

  const line = (id: string, markId: string): PatternMark => ({
    id,
    pieceId,
    mode: 'line',
    points: [
      { x: 0.1, y: 0.3 },
      { x: 0.8, y: 0.3 },
    ],
    pointBindings: [{ ...rule, reference: { kind: 'mark', markId } }],
  });
  const a = line('a', 'b');
  const b = line('b', 'a');
  const directed: PatternMark = {
    ...a,
    pointBindings: [{ ...rule, direction: 'parallel', translate: true, reverseDirection: true }],
  };
  expect(parseShirtProject({ ...archive.project, patternMarks: [directed] }).patternMarks).toEqual([
    directed,
  ]);
  for (const incompatible of [
    { ...directed, mode: 'curve' },
    { ...directed, points: [...a.points, ...a.points] },
    { ...directed, tangentFractions: [{ x: 0.1, y: 0.1 }] },
    { ...directed, points: [a.points[0], a.points[0]] },
  ]) {
    expect(() => parseShirtProject({ ...archive.project, patternMarks: [incompatible] })).toThrow(
      /unsupported point constraint/i,
    );
    vi.stubGlobal('localStorage', {
      getItem: (key: string) =>
        key === patternMarksKey(fixture) ? JSON.stringify([ratio, incompatible]) : null,
    });
    try {
      expect(() => readPatternMarks(fixture)).toThrow(/internal line/i);
    } finally {
      vi.unstubAllGlobals();
    }
  }
  expect(() => parseShirtProject({ ...archive.project, patternMarks: [a, b] })).toThrow(
    'circular point bindings',
  );
  const missing = parseShirtProject({ ...archive.project, patternMarks: [a] });
  expect(missing.patternMarks).toEqual([a]);
});

it('keeps a landmark fixed when switching drawn lines, then follows only its new guide', async () => {
  const { fixture } = await pattern();
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId)!;
  const fractions = (...values: [number, number][]) =>
    values.map(([x, y]) => toPieceFraction(piece, { x, y }));
  const line: PatternMark = {
    id: 'old',
    pieceId,
    mode: 'line',
    points: fractions([20, 20], [120, 20]),
  };
  const guide: PatternMark = { ...line, id: 'new', points: fractions([120, 50], [20, 50]) };
  const mark: PatternMark = {
    id: 'point',
    pieceId,
    mode: 'drill',
    placementKind: 'landmark',
    text: 'Pocket',
    points: fractions([50, 20]),
    pointBindings: [
      {
        index: 0,
        reference: { kind: 'mark', markId: line.id },
        station: { unit: 'mm', value: 30 },
        offsetMm: 0,
      },
    ],
  };
  const review = (second: PatternMark) => {
    const sheet = applyShirtDrawnMarks(fixture, [line, second, mark]);
    const lines = landmarkLines(
      sheet,
      internalRulers(gradeArtwork(sheet, pieceId, 'M').get('M'), unstacked),
    );
    const ref = lines.find((l) => l.ref.kind === 'mark' && l.ref.markId === second.id)!;
    return landmarkReview(sheet, pieceId, lines, unstacked, mark.id, ref.key);
  };
  const result = review(guide);
  expect(result.update?.text).toBe('Pocket');
  expect(result.origin).toBe('from left');
  expect(result.distance).toBeCloseTo(30);
  expect(result.offsetMm).toBeCloseTo(30);
  expect(dist(result.geometry.target, { x: 50, y: 20 })).toBeLessThan(1e-6);
  const relocated = applyShirtDrawnMarks(fixture, [
    { ...guide, points: fractions([120, 60], [20, 60]) },
    result.update!,
  ]);
  expect(dist(markPath(relocated, result.update!)[0]!, { x: 50, y: 30 })).toBeLessThan(1e-6);
  expect(() => review({ ...guide, points: fractions([70, 50], [120, 50]) })).toThrow(/would move/);
  expect(() =>
    review({ ...guide, points: fractions([40, 10], [40, 50], [60, 50], [60, 10]) }),
  ).toThrow(/equally close/);
});

it('translates a complete shape with an internal line and reports missing, shortened and circular references', async () => {
  const { fixture } = await pattern();
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
  const fractions = (...values: [number, number][]) =>
    values.map(([x, y]) => toPieceFraction(piece, { x, y }));
  const line: PatternMark = {
    id: 'guide',
    pieceId,
    mode: 'line',
    points: fractions([20, 20], [120, 20]),
  };
  const rule: PointLineBinding = {
    index: 0,
    reference: { kind: 'mark', markId: line.id },
    station: { unit: 'mm', value: 30 },
    offsetMm: 25,
    translate: true,
  };
  const pocket: PatternMark = {
    id: 'pocket',
    pieceId,
    mode: 'polygon',
    points: fractions([50, 20], [90, 20], [90, 40], [50, 40]),
    pointBindings: [rule],
  };
  const one = applyShirtDrawnMarks(fixture, [line, pocket]);
  expect(markPath(one, pocket)[0]).toEqual({ x: 50, y: 45 });

  const moved = { ...line, points: fractions([23, 70], [23, 10]) };
  const two = applyShirtDrawnMarks(fixture, [moved, pocket]);
  const translated = two.authoredPatternMarks![1]!;
  expect(markPath(two, translated)[0]).toEqual({ x: 48, y: 40 });
  expect(dist(markPath(two, translated)[0]!, markPath(two, translated)[1]!)).toBeCloseTo(40);
  expect(dist(markPath(two, translated)[1]!, markPath(two, translated)[2]!)).toBeCloseTo(20);

  const missing = applyShirtDrawnMarks(fixture, [pocket]);
  const short = applyShirtDrawnMarks(fixture, [
    { ...line, points: fractions([20, 20], [30, 20]) },
    pocket,
  ]);
  for (const unresolved of [missing, short]) {
    expect(patternMarkControls(unresolved, pocket).results[0]?.geometry).toBeUndefined();
    expect(markPath(unresolved, pocket)[0]).toEqual({ x: 50, y: 20 });
  }

  const other: PatternMark = { ...line, id: 'other', pointBindings: [rule] };
  const cycle: PatternMark = {
    ...line,
    pointBindings: [{ ...rule, reference: { kind: 'mark', markId: other.id } }],
  };
  expect(patternBindingDependsOn([other], other.id, line.id)).toBe(true);
  const circular = applyShirtDrawnMarks(fixture, [other, cycle, pocket]);
  expect(patternMarkControls(circular, pocket).results[0]?.geometry).toBeUndefined();
});
