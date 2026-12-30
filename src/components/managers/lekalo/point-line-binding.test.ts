import { expect, it, vi } from 'vitest';
import { readShirtDraftProject } from './draft-project';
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
  type PointLineBinding,
} from './point-line-binding';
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
  expect(() => parseShirtProject({ ...archive.project, patternMarks: [a, b] })).toThrow(
    'circular point bindings',
  );
  const missing = parseShirtProject({ ...archive.project, patternMarks: [a] });
  expect(missing.patternMarks).toEqual([a]);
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

it('positions from centre front and shoulder and rejects ambiguous guide crossings', () => {
  const front = { kind: 'mark', markId: 'cf' } as const;
  const shoulder = { kind: 'mark', markId: 'shoulder' } as const;
  const b: PointLineBinding = {
    index: 0,
    translate: true,
    station: { unit: 'mm', value: 0 },
    reference: front,
    offsetMm: 70,
    level: { reference: shoulder, dropMm: 180 },
  };
  const locate = (x: number, y: number, fold = false) =>
    applyPointLineBindings(
      [
        { x: 0, y: 0 },
        { x: 105, y: -110 },
      ],
      [b],
      (r) => ({
        points:
          r === front
            ? [{ x, y: 400 }, { x, y: 0 }, ...(fold ? [{ x: x + 2, y: 390 }] : [])]
            : [
                { x: 30, y },
                { x: 90, y: y - 30 },
              ],
      }),
    );
  expect(locate(10, 380).points).toEqual([
    { x: 80, y: 200 },
    { x: 185, y: 90 },
  ]);
  expect(locate(15, 370).points).toEqual([
    { x: 85, y: 190 },
    { x: 190, y: 80 },
  ]);
  expect(locate(10, 380, true).results[0]!.geometry).toBeUndefined();
  expect(locate(10, 100).results[0]!.geometry).toBeUndefined();
});
it('rotates a fixed-length line with its reference tangent or normal at either end', () => {
  const rule: PointLineBinding = {
    index: 0,
    translate: true,
    station: { unit: 'mm', value: 40 },
    reference: { kind: 'mark', markId: 'seam' },
    offsetMm: 0,
    direction: 'tangent',
  };
  const place = (r: PointLineBinding) =>
    applyPointLineBindings(
      [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
      ],
      [r],
      () => ({
        points: [
          { x: 0, y: 0 },
          { x: 0, y: 100 },
        ],
      }),
    ).points;
  expect(place(rule)).toEqual([
    { x: 0, y: 40 },
    { x: 0, y: 70 },
  ]);
  expect(place({ ...rule, direction: 'parallel', offsetMm: 10 })).toEqual([
    { x: -10, y: 40 },
    { x: -10, y: 70 },
  ]);
  expect(place({ ...rule, direction: 'perpendicular', index: 1, reverseDirection: true })).toEqual([
    { x: 30, y: 40 },
    { x: 0, y: 40 },
  ]);
});
