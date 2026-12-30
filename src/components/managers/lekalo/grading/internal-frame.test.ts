import { expect, it } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import { readManifest } from 'lib/pattern-import/manifest';
import { authoredInternalVertices } from 'lib/pattern-import/manifest/authored-internal';
import { strFromU8, unzipSync } from 'fflate';
import { readShirtDraftProject } from '../draft-project';
import { applyShirtDarts, dartPaths } from '../darts';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
  type ShirtProjectState,
} from '../export-project';
import {
  applyShirtDrawnMarks,
  fromPieceFraction,
  markPath,
  patternBindingDependsOn,
  type PatternMark,
} from '../pattern-marks';
import { applyWorkspacePattern, withWorkspaceBoundary } from '../workspace-pieces';
import { preserveGradeDrawing, reviewGradeDrawing } from './internal-frame';
import { internalRulers, internalRoute } from './internal-ruler';
import { internalLandmark } from './internal-landmark';
import { alongRun } from './front-ruler';
import { unstacked } from './stack';
import { shirtConstructionFeatures } from '../sewing';
import {
  boundaryReferenceOptions,
  resolvePointLineBinding,
  type PointLineBinding,
} from '../point-line-binding';
import { validateArchiveMarks } from './archive-marks';
import { linkedDrawingPreview } from '../linked-drawing';
import { sizeRangeArchiveSchema } from './grade-archive';

const pieceId = 'panel';
const outline = (width: number, height: number) => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
];

async function resize(width: number, height: number) {
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Grade frame',
    size: 'M',
  });
  const original = {
    removed: [],
    pieces: [{ id: pieceId, name: 'Front', outline: outline(150, 100) }],
  };
  const before = applyWorkspacePattern(draft.fixture, original);
  const cut = before.pieces.find((p) => p.pieceId === pieceId)!.contours[0];
  const geometry = withWorkspaceBoundary(original, before, {
    pieceId,
    role: 'cut-boundary',
    points: outline(width, height),
    vertexIds: cut.vertices.map((v) => v.vertexId),
  });
  const bound: PatternMark = {
    id: 'landmark',
    mode: 'drill',
    placementKind: 'landmark',
    pieceId,
    points: [{ x: 0.2, y: 0.2 }],
    pointBindings: [
      {
        index: 0,
        reference: {
          kind: 'boundary',
          role: 'cut-boundary',
          from: cut.vertices[1]!.vertexId,
          to: cut.vertices[2]!.vertexId,
        },
        station: { unit: 'mm', value: 30 },
        offsetMm: 25,
      },
    ],
  };
  return { draft, before, geometry, bound, after: applyWorkspacePattern(draft.fixture, geometry) };
}

it('checks a shortened sewing line even when the cut and its bounding box stay fixed', async () => {
  const { draft } = await resize(150, 100);
  const stitched = (height: number) =>
    applyWorkspacePattern(draft.fixture, {
      removed: [],
      pieces: [
        {
          id: pieceId,
          name: 'Front',
          outline: outline(150, 100),
          sewing: outline(130, height).map(({ x, y }) => ({ x: x + 10, y: y + 10 })),
        },
      ],
    });
  const before = stitched(80);
  const sewing = boundaryReferenceOptions(before, pieceId).filter(
    ({ reference }) => reference.role === 'sewing-boundary',
  );
  const mark: PatternMark = {
    id: 'seam-point',
    pieceId,
    mode: 'drill',
    points: [{ x: 0.5, y: 0.5 }],
    pointBindings: [
      {
        index: 0,
        reference: sewing[1]!.reference,
        station: { unit: 'mm', value: 60 },
        offsetMm: 5,
      },
    ],
  };
  expect(markPath(before, mark)).toEqual([{ x: 135, y: 70 }]);
  expect(() => preserveGradeDrawing(before, stitched(65), [mark], [])).not.toThrow();
  expect(() => preserveGradeDrawing(before, stitched(55), [mark], [])).toThrow(
    /Front .*60 mm.*stitching line.*55 mm/,
  );
  const across = boundaryReferenceOptions(before, pieceId).find(
    (o) => o.reference.role === 'cut-boundary' && o.axis === 'Vertical',
  )!;
  const two: PatternMark = {
    ...mark,
    pointBindings: [
      {
        index: 0,
        station: { unit: 'mm', value: 0 },
        reference: across.reference,
        offsetMm: -25,
        level: { reference: sewing[2]!.reference, dropMm: 70 },
      },
    ],
  };
  expect(markPath(before, two)).toEqual([{ x: 125, y: 20 }]);
  expect(reviewGradeDrawing(before, stitched(65), [two], []).changes[0].distance).toBeCloseTo(15);
  expect(() => preserveGradeDrawing(before, stitched(55), [two], [])).toThrow(/both guides/);
});

it('distinguishes a shared vertex from ambiguous crossings and respects the selected height end', () => {
  const rule: PointLineBinding = {
    index: 0,
    station: { unit: 'mm', value: 0 },
    reference: { kind: 'mark', markId: 'edge' },
    offsetMm: 60,
    level: { reference: { kind: 'mark', markId: 'shoulder' }, dropMm: 120, end: true },
  };
  const height = {
    points: [
      { x: 70, y: 140 },
      { x: 90, y: 150 },
    ],
  };
  const solve = (values: number[]) =>
    resolvePointLineBinding({ points: values.map((y, x) => ({ x, y })) }, rule, height);
  expect(solve([0, 30, 50])?.target).toEqual({ x: 61, y: 30 });
  for (const ys of [
    [0, 30, 30, 40],
    [0, 40, 0],
    [0, 10],
  ])
    expect(solve(ys)).toBeUndefined();
  expect(resolvePointLineBinding({ points: height.points }, rule)).toBeUndefined();
});

it('rejects a dependency cycle through the height end alone', async () => {
  const { bound } = await resize(160, 105);
  const link = bound.pointBindings![0];
  const lines: PatternMark[] = ['a', 'b'].map((id, i) => ({
    ...line,
    id,
    pointBindings: [
      { ...link, level: { reference: { kind: 'mark', markId: i ? 'a' : 'b' }, dropMm: 15 } },
    ],
  }));
  expect(patternBindingDependsOn(lines, 'a', 'b')).toBe(true);
  expect(() => validateArchiveMarks(lines, [pieceId])).toThrow(/circular/);
});

it('previews changes to a height guide and blocks a dependent pocket leaving the material', async () => {
  const { before, bound } = await resize(150, 100);
  const height = (y: number): PatternMark => ({
    id: 'guide',
    pieceId,
    mode: 'line',
    points: [
      { x: 0.1, y },
      { x: 0.7, y },
    ],
  });
  const pocket: PatternMark = {
    id: 'pocket',
    text: 'Pocket',
    mode: 'polygon',
    pieceId,
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.4, y: 0.5 },
      { x: 0.4, y: 0.3 },
      { x: 0.2, y: 0.3 },
    ],
    pointBindings: [
      {
        ...bound.pointBindings![0],
        translate: true,
        offsetMm: -60,
        level: { reference: { kind: 'mark', markId: 'guide' }, dropMm: 30 },
      },
    ],
  };
  const marks = [height(0.9), pocket];
  const preview = (y: number) => linkedDrawingPreview(before, marks, height(y));
  expect(preview(0.8)[0].path[0]).toEqual({ x: 90, y: 50 });
  expect(() => preview(0.4)).toThrow(/Pocket.*outside/);
  expect(() => preview(0.2)).toThrow(/Pocket.*reference/);
  expect(preview(0.9)[0].path[0]).toEqual({ x: 90, y: 60 });
});

const line: PatternMark = {
  id: 'curve',
  mode: 'line',
  pieceId,
  points: [
    { x: 0.15, y: 0.45 },
    { x: 0.55, y: 0.6 },
  ],
  tangentFractions: [{ x: 0.14, y: 0.13 }, null],
  incomingTangentFractions: [null, { x: 0.1, y: -0.14 }],
};

it('holds the chosen end on an authored line and previews indirect motion before writing', async () => {
  const { before, after, bound } = await resize(170, 120);
  const support: PatternMark = {
    id: 'support',
    mode: 'line',
    pieceId,
    points: [
      { x: 0.1, y: 0.3 },
      { x: 0.8, y: 0.3 },
    ],
    pointBindings: [{ ...bound.pointBindings![0], index: 1 }],
  };
  const initial = applyShirtDrawnMarks(before, [support]);
  const [ruler] = internalRulers(
    { features: shirtConstructionFeatures(initial, pieceId) },
    unstacked,
  );
  const route = internalRoute(ruler, 'after');
  const point = alongRun(route, 60).at;
  const linked: PatternMark = {
    ...internalLandmark(initial, pieceId, ruler, route, 60, point),
    id: 'control',
  };
  expect(linked.pointBindings![0]).toMatchObject({
    reference: { kind: 'mark', markId: support.id },
    fromEnd: true,
  });
  const marks = [line, support, linked];
  const result = reviewGradeDrawing(before, after, marks, []);
  expect(result.error).toBeUndefined();
  expect(result.changes.map((m) => m.id)).toEqual(['support', 'control']);
  const change = result.changes[1];
  expect(change.before).toEqual([{ x: 65, y: 30 }]);
  expect(change.after).toEqual([{ x: 85, y: 30 }]);
  expect(change.distance).toBeCloseTo(20);
  const saved = preserveGradeDrawing(before, after, marks, []).marks;
  expect(markPath(applyShirtDrawnMarks(after, saved), saved[2])).toEqual(change.after);
  expect(markPath(applyShirtDrawnMarks(before, marks), linked)).toEqual(change.before);
  const shortened = await resize(95, 100);
  const lost = reviewGradeDrawing(before, shortened.after, [support, linked], []);
  expect(lost.error).toMatch(/60 mm from the end.*55 mm/);
  expect(lost.changes).toEqual([
    { id: 'control', pieceId, before: change.before, after: [], distance: 0 },
  ]);
  expect(() => preserveGradeDrawing(before, shortened.after, [support, linked], [])).toThrow(
    /60 mm/,
  );
});

it('preserves free curves and dart tips in mm, moves an attached point with its edge, and reopens the drawing', async () => {
  const { draft, before, geometry, bound, after } = await resize(170, 120);
  const linked: PatternMark = {
    ...bound,
    id: 'on-curve',
    pointBindings: [
      {
        index: 0,
        reference: { kind: 'mark', markId: line.id },
        station: { unit: 'mm', value: 15 },
        offsetMm: 3,
      },
    ],
  };
  const pocket: PatternMark = {
    id: 'pocket',
    mode: 'polygon',
    pieceId,
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.4, y: 0.5 },
      { x: 0.4, y: 0.3 },
      { x: 0.2, y: 0.3 },
    ],
    pointBindings: [
      {
        ...bound.pointBindings![0],
        station: { unit: 'mm', value: 0 },
        translate: true,
        offsetMm: -60,
        level: {
          reference: boundaryReferenceOptions(before, pieceId)[2].reference,
          dropMm: 30,
          end: true,
        },
      },
    ],
  };
  const original = [line, bound, linked, pocket];
  const initial = applyShirtDrawnMarks(before, original);
  const { marks, darts } = preserveGradeDrawing(before, after, original, [
    {
      id: 'dart',
      pieceId,
      kind: 'fish-eye',
      widthMm: 8,
      top: { x: 0.7, y: 0.8 },
      bottom: { x: 0.7, y: 0.2 },
      widest: 0.5,
    },
  ]);
  const edited = applyShirtDarts(applyShirtDrawnMarks(after, marks), darts, true);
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
    patternMarks: marks,
    darts,
    editable: { draftName: 'Grade frame', geometry, edits: {}, seams: [] },
  });
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const manifest = readManifest(strFromU8(files['patterns/current.dxf']));
  const paths = manifest?.blocks
    .flatMap((b) => b.authoredInternal ?? [])
    .filter((a) => a.label === 'draft-cad:fish-eye');
  expect(paths).toHaveLength(1);
  expect(paths![0].closed).toBe(true);
  expect(paths![0].vertices).toEqual(authoredInternalVertices(dartPaths(edited.authoredDarts![0])));
  const archive = await readShirtProjectArchive(new File([blob], 'graded-drawing.zip'));
  const saved = archive.project.patternMarks!;
  const restored = applyShirtDrawnMarks(
    applyWorkspacePattern(draft.fixture, archive.editable.geometry),
    saved,
  );
  expect(markPath(initial, bound)).toEqual([{ x: 125, y: 30 }]);
  expect(markPath(restored, saved[1]!)).toEqual([{ x: 145, y: 30 }]);
  const oldPocket = markPath(initial, pocket),
    moved = markPath(restored, saved[3]!);
  expect(oldPocket[0]).toEqual({ x: 90, y: 70 });
  expect(moved).toHaveLength(oldPocket.length);
  oldPocket.forEach(({ x, y }, i) =>
    expect(dist({ x: x + 20, y: y + 20 }, moved[i])).toBeLessThan(1e-7),
  );
  const range = sizeRangeArchiveSchema.parse({
    base: 'M',
    rows: [],
    construction: [{ size: 'L', sha256: '0'.repeat(64), marks: [saved[3]] }],
  });
  expect(range.construction?.[0].marks?.[0].pointBindings).toEqual(pocket.pointBindings);
  for (const index of [0, 2]) {
    const points = markPath(initial, original[index]!);
    const reopened = markPath(restored, saved[index]!);
    expect(reopened).toHaveLength(points.length);
    expect(Math.max(...points.map((p, i) => dist(p, reopened[i]!)))).toBeLessThan(1e-7);
  }
  const piece = restored.pieces.find((p) => p.pieceId === pieceId)!;
  const dart = archive.project.darts?.[0];
  if (dart?.kind !== 'fish-eye') throw new Error('Dart was lost');
  expect(dist(fromPieceFraction(piece, dart.top), { x: 105, y: 80 })).toBeLessThan(1e-7);
  expect(dist(fromPieceFraction(piece, dart.bottom), { x: 105, y: 20 })).toBeLessThan(1e-7);
});

it('rejects a shortened reference and a cut across an internal line before saving', async () => {
  const { before, after, bound } = await resize(150, 25);
  expect(() => preserveGradeDrawing(before, after, [bound], [])).toThrow(/30 mm.*cut edge.*25 mm/);
  expect(() => preserveGradeDrawing(before, after, [line], [])).toThrow(/inside/);
  const marks = [line];
  expect(preserveGradeDrawing(before, before, marks, []).marks).toBe(marks);
});
