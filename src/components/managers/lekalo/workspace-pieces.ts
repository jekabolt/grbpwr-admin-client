import { recoverGradeRange } from './grading/range-storage';
import { parameters, validParameters, splitCubic, joinCubic } from './contour-cubic';
import { landmarkSchema, type Landmark } from './desk-landmarks';
import { savedPath, type SavedPath } from './desk-path';
import { ruleSchema, type Rule } from './desk-rule-schema';
import { recoverContour, recoverRange } from './contour-storage';
import { v4 as uuidv4 } from 'uuid';
import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { Euler, Matrix4, Quaternion } from 'three';
import { collarPlacements } from './collar-unit-ids';
import {
  ringSelfIntersects,
  ringStrictlyInside,
} from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { fitGrainInside } from 'lib/pattern-import/semantics/grain-inside';
import { areaOf } from 'lib/pattern-import/write/geom';
import type { CadTablePieceFeatures } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { PieceSizeSpec } from 'lib/pattern-import/types';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtPoint,
  type ShirtWorkspaceRef,
} from './fixture';
import { mapShirtPieceFeatures } from './piece-edits';
import { shirtHasUnverifiedStitchContour } from './sewing';
import { seamWalkRange, trimSeamSamples } from './seam-span';
import { shirtLayerGuideSchema, type ShirtLayerGuide } from './layer-guides';
import { symmetryMatch, symmetryStations, type SymmetryLink } from './symmetry';
import {
  applyGradeOverlays,
  assertGradeLocks,
  gradeDimensionsOf,
  storedGradingSchema,
  savedGradeSheet,
  type GradingDocument,
} from './grading/document';
import { changedGradeSizes, mirrorGrades } from './grading/mirror';
import { dependencyOrder } from './grading/dependency-graph';
import { facingRecipe, type FacingRecipe } from './grading/facing-params';

export type WorkspaceOutlineCurve = Readonly<{
  startId: string;
  endId: string;
  startControl: ShirtPoint;
  endControl: ShirtPoint;
  parameters?: readonly number[];
}>;

export type WorkspacePatternPiece = Readonly<{
  id: string;
  name: string;
  outline: readonly ShirtPoint[];
  outlineVertexIds?: readonly string[];
  outlineCurves?: readonly WorkspaceOutlineCurve[];
  sourceCenterMm?: ShirtPoint;
  sewing?: readonly ShirtPoint[];
  unverifiedStitchContour?: true;
  features?: CadTablePieceFeatures;
  grades?: Readonly<Record<string, readonly ShirtPoint[]>>;
  facing?: FacingRecipe;
  facingOf?: string;
  layer?: Readonly<{ sourceId: string; side: 'over' | 'under' }>;
}>;

// Stored contour records also come from Contour Edit. Re-saving a partially
// understood piece would discard constraints in the source or a single size.
const outlineInsertion = z.strictObject({
  pieceId: z.string().min(1),
  id: z.string().min(1),
  startId: z.string().min(1),
  endId: z.string().min(1),
  ratio: z.number().gt(0).lt(1),
});

const boundaryEditSchema = z
  .strictObject({
    pieceId: z.string().min(1),
    role: z.enum(['cut-boundary', 'sewing-boundary']),
    points: z.array(z.object({ x: z.number(), y: z.number() })).min(3),
    vertexIds: z.array(z.string().min(1)),
    features: z.custom<CadTablePieceFeatures>().optional(),
  })
  .refine(
    ({ points, vertexIds }) =>
      points.length === vertexIds.length && new Set(vertexIds).size === vertexIds.length,
  );

export type WorkspaceBoundaryEdit = z.infer<typeof boundaryEditSchema>;

// Contour's desk-path pins refer to existing material stations. Retain the
// controls verbatim, separate from the sampled outline and per-size offsets.
// Never silently strip a newer control format on the next grading save.
export type WorkspacePatternGeometry = Readonly<{
  grading?: GradingDocument;
  removed: readonly string[];
  boundaryEdits?: readonly WorkspaceBoundaryEdit[];
  outlineInsertions?: readonly z.infer<typeof outlineInsertion>[];
  pieces: readonly WorkspacePatternPiece[];
  layerGuides?: readonly ShirtLayerGuide[];
  contourRules?: Rule[];
  fitLandmarks?: readonly Landmark[];
  editablePaths?: SavedPath[];
  symmetryLinks?: readonly SymmetryLink[];
}>;

const point = z.object({ x: z.number(), y: z.number() });
export const workspacePatternSchema = z.strictObject({
  grading: storedGradingSchema.optional(),
  removed: z.array(z.string()),
  boundaryEdits: z.array(boundaryEditSchema).optional(),
  outlineInsertions: z.array(outlineInsertion).max(1024).optional(),
  layerGuides: z.array(shirtLayerGuideSchema).optional(),
  contourRules: z.array(ruleSchema).optional(),
  fitLandmarks: z.array(landmarkSchema).optional(),
  editablePaths: z.array(savedPath).optional(),
  symmetryLinks: z
    .array(z.strictObject({ a: z.string().min(1), b: z.string().min(1), sewing: z.boolean() }))
    .max(128)
    .refine((links) => new Set(links.flatMap(({ a, b }) => [a, b])).size === links.length * 2)
    .optional(),
  pieces: z.array(
    z
      .strictObject({
        id: z.string().min(1),
        name: z.string().min(1),
        outline: z.array(point).min(3),
        outlineVertexIds: z.array(z.string().min(1)).optional(),
        outlineCurves: z
          .array(
            z.strictObject({
              startId: z.string().min(1),
              endId: z.string().min(1),
              startControl: point,
              endControl: point,
              parameters: z.array(z.number().min(0).max(1)).optional(),
            }),
          )
          .max(256)
          .optional(),
        sourceCenterMm: point.optional(),
        sewing: z.array(point).min(3).optional(),
        unverifiedStitchContour: z.literal(true).optional(),
        features: z.custom<CadTablePieceFeatures>().optional(),
        facing: facingRecipe.optional(),
        grades: z
          .record(z.string().regex(/^[A-Za-z0-9_-]{1,16}$/), z.array(point).min(3))
          .optional(),
        facingOf: z.string().min(1).optional(),
        layer: z
          .strictObject({ sourceId: z.string().min(1), side: z.enum(['over', 'under']) })
          .optional(),
      })
      .refine(({ outline, outlineVertexIds, outlineCurves }) => {
        if (!outlineVertexIds) return !outlineCurves?.length;
        const ids = new Set(outlineVertexIds);
        return (
          outlineVertexIds.length === outline.length &&
          ids.size === outline.length &&
          (!outlineCurves ||
            outlineCurves.every((curve) => {
              const { startId, endId } = curve;
              if (startId === endId || !ids.has(startId) || !ids.has(endId)) return false;
              if (!curve.parameters) return true;
              const count =
                (outlineVertexIds.indexOf(endId) - outlineVertexIds.indexOf(startId) + ids.size) %
                ids.size;
              return validParameters(curve.parameters, count);
            }))
        );
      }),
  ),
}).superRefine(({ grading, symmetryLinks, pieces, removed }, ctx) => {
  const rules = grading?.dependencies ?? [];
  if (!rules.length && !grading?.sheets.some((s) => s.rows.some((r) => r.facing))) return;
  try {
    dependencyOrder(rules, symmetryLinks, pieces, grading?.sheets);
    for (const s of grading?.sheets ?? []) {
      for (const r of s.rows) {
        if (!r.facing || r.facing.state === 'detached') continue;
        const owner = pieces.find((p) => p.id === s.pieceId);
        if (owner?.facing?.pieceId !== r.facing.sourceId || !owner.grades?.[r.size] ||
          removed.includes(r.facing.sourceId) || owner.facing.reference.role !== r.facing.role)
          throw new Error('Review the source of the graded facing.');
      }
    }
    const missing = rules.find(({ lead, follow }) =>
      removed.includes(lead.pieceId) || removed.includes(follow.pieceId),
    );
    if (missing) throw new Error('Review the removed piece in the grading links.');
  } catch (e) {
    ctx.addIssue({
      code: 'custom',
      path: ['grading', 'dependencies'],
      message: e instanceof Error ? e.message : 'Review the grading links.',
    });
  }
});
const empty: WorkspacePatternGeometry = { removed: [], pieces: [] };

export const workspacePatternKey = (fixture: ShirtWorkspaceRef) =>
  `lekalo:shirt-workspace-pieces:1:${shirtWorkspaceIdentity(fixture)}`;

// The Contour editor owns its multi-size journal. Don't replay one size
// independently while a whole family still needs recovery.
export function checkContourRange(fixture: ShirtFixture) {
  const owner = fixture.gradeSource
    ? { ...fixture.gradeSource, archiveId: fixture.archiveId }
    : fixture;
  let pending: string | null;
  try {
    pending = wsLocal.getItem('lekalo:contour-range-pending:1:' + shirtWorkspaceIdentity(owner));
  } catch {
    // The existing reader allows in-memory work when storage is disabled.
    return;
  }
  if (pending !== null)
    throw Error('Reopen the project in Contour Edit to recover the size range first.');
  recoverGradeRange(shirtWorkspaceIdentity(owner));
}

export function readWorkspacePattern(fixture: ShirtFixture): WorkspacePatternGeometry {
  checkContourRange(fixture);
  recoverContour(shirtWorkspaceIdentity(fixture));
  const guides = fixture.sheetLayers?.guides;
  const initial = () => guides?.length ? { ...empty, layerGuides: guides } : empty;
  let bytes: string | null;
  try {
    bytes = wsLocal.getItem(workspacePatternKey(fixture));
  } catch {
    // Keep in-memory use available when the browser has disabled storage.
    return initial();
  }
  if (bytes == null) return initial();
  let raw: unknown;
  try {
    raw = JSON.parse(bytes);
    const saved = workspacePatternSchema.parse(raw);
    if (guides?.length && !saved.layerGuides) return { ...saved, layerGuides: guides };
    return saved;
  } catch (error) {
    const unknownField =
      error instanceof z.ZodError
        ? error.issues.find((issue) => issue.code === 'unrecognized_keys')
        : undefined;
    if (unknownField) {
      const subject =
        unknownField.path[0] === 'contourRules' ? 'these contour rules' : 'this pattern';
      throw new Error(
        'Open ' + subject + ' in the version that saved it. The saved pattern has been preserved.',
        { cause: error },
      );
    }
    if (raw && typeof raw === 'object' && 'editablePaths' in raw) {
      throw new Error('Cannot open this contour project. The saved pattern has been preserved.', {
        cause: error,
      });
    }
    if (raw && typeof raw === 'object' && 'contourRules' in raw) {
      throw new Error('Cannot open these contour rules. The saved pattern has been preserved.', {
        cause: error,
      });
    }
    if (raw && typeof raw === 'object' && 'grading' in raw) {
      throw new Error('Cannot open this grading version. The saved pattern has been preserved.', {
        cause: error,
      });
    }
    if (
      raw && typeof raw === 'object' && 'pieces' in raw && Array.isArray(raw.pieces) &&
      raw.pieces.some((piece) => piece?.outlineCurves?.length)
    ) {
      throw new Error('Cannot open these curves. The saved pattern has been preserved.', {
        cause: error,
      });
    }
    throw new Error('Cannot open this saved pattern. The original data has been preserved.', { cause: error });
  }
}

export function fitWorkspaceGrain(grain: PieceSizeSpec['grain'], outline: readonly ShirtPoint[]) {
  if (!grain) return null;
  const fitted = fitGrainInside(grain.a, grain.b, [outline], { minMm: 1, tol: 0.05 });
  return fitted ? { ...grain, a: fitted[0], b: fitted[1] } : null;
}

export function withWorkspaceBoundary(
  state: WorkspacePatternGeometry,
  fixture: ShirtFixture,
  edit: WorkspaceBoundaryEdit,
): WorkspacePatternGeometry {
  // Imported paths already carry stations finer than the drafting minimum.
  assertPatternOutline(edit.points, edit.points);
  const piece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === edit.pieceId);
  const otherRole = edit.role === 'cut-boundary' ? 'sewing-boundary' : 'cut-boundary';
  const other = piece?.contours
    .find(({ role }) => role === otherRole)
    ?.vertices.map(({ pointMm }) => pointMm);
  const current = piece?.contours
    .find(({ role }) => role === edit.role)
    ?.vertices.map(({ pointMm }) => pointMm);
  const inner = edit.role === 'cut-boundary' ? other : current;
  const outer = edit.role === 'cut-boundary' ? current : other;
  const nextInner = edit.role === 'cut-boundary' ? other : edit.points;
  const nextOuter = edit.role === 'cut-boundary' ? edit.points : other;
  if (
    nextInner &&
    nextOuter &&
    ((edit.role === 'sewing-boundary' && !current) ||
      (inner && outer && ringStrictlyInside(inner, outer))) &&
    !ringStrictlyInside(nextInner, nextOuter)
  )
    throw new Error('Keep the sewing line inside the cutting outline.');
  return saveWorkspaceBoundaries(state, [edit]);
}

export function saveWorkspaceBoundaries(
  state: WorkspacePatternGeometry,
  updates: readonly WorkspaceBoundaryEdit[],
): WorkspacePatternGeometry {
  const edges = new Map(
    (state.boundaryEdits ?? []).map((item) => [item.pieceId + ':' + item.role, item]),
  );
  for (const edit of updates) {
    const key = edit.pieceId + ':' + edit.role;
    edges.set(key, { ...edges.get(key), ...edit });
  }
  return { ...state, boundaryEdits: [...edges.values()] };
}

export function workspaceCutPiece(
  name: string,
  spec: PieceSizeSpec,
  quantity: number,
): WorkspacePatternPiece {
  return {
    id: `piece-${uuidv4()}`,
    name,
    outline: spec.cut,
    sewing: spec.seam ?? undefined,
    features: {
      pieceLabel: name,
      materialLabel: null,
      quantity,
      grain: spec.grain,
      fold: spec.fold,
      internal: spec.internal,
      notches: spec.notches,
      drills: spec.drills,
      pointMarks: spec.pointMarks,
      textMarks: spec.textMarks,
    },
  };
}

export function copyWorkspacePatternPiece(
  fixture: ShirtFixture,
  pieceId: string,
  name: string,
  mirror?: 'x' | 'y',
): WorkspacePatternPiece {
  const piece = fixture.tableProjection.pieces.find((value) => value.pieceId === pieceId);
  if (!piece) throw new Error('Choose a pattern piece.');
  const cut = fixture.pieces.find((value) => value.pieceId === pieceId)!;
  const center = cut.sourceCenterMm;
  const map = ({ x, y }: ShirtPoint) => ({
    x: mirror === 'x' ? 2 * center.x - x : x,
    y: mirror === 'y' ? 2 * center.y - y : y,
  });
  const rings = piece.contours.map(({ vertices }) => {
    const points = vertices.map(({ pointMm }) => map(pointMm));
    return mirror ? points.reverse() : points;
  });
  const original = fixture.pieceFeatures.get(
    patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey),
  );
  return {
    id: `piece-${uuidv4()}`,
    name,
    outline: rings[0]!,
    sewing: rings[1],
    unverifiedStitchContour: shirtHasUnverifiedStitchContour(fixture, pieceId) || undefined,
    features: original && mapShirtPieceFeatures(original, name, map),
  };
}

export function copyWorkspacePatternLayer(
  fixture: ShirtFixture,
  sourceId: string,
  name: string,
  side: 'over' | 'under',
): WorkspacePatternPiece {
  const layer = copyWorkspacePatternPiece(fixture, sourceId, name);
  const origin = fixture.pieces.find(({ pieceId }) => pieceId === sourceId)!;
  const offset = (origin.cameraMm.maxX - origin.cameraMm.minX + 30) * (side === 'over' ? 1 : -1);
  const move = ({ x, y }: ShirtPoint) => ({ x: x + offset, y });
  return {
    ...layer,
    outline: layer.outline.map(move),
    sewing: layer.sewing?.map(move),
    sourceCenterMm: move(origin.sourceCenterMm),
    features: layer.features && mapShirtPieceFeatures(layer.features, name, move),
    layer: { sourceId, side },
  };
}

export class OutlineSpacingError extends Error {
  constructor(
    readonly edge: number,
    readonly gap: number,
  ) {
    super('Two outline points are too close. Increase the distance between them.');
  }
}

export function assertPatternOutline(
  points: readonly ShirtPoint[],
  sampledSource?: readonly ShirtPoint[],
) {
  if (points.length < 3 || areaOf(points) < 1 || ringSelfIntersects(points))
    throw new Error('An outline needs three or more distinct points and cannot cross itself.');
  for (const [index, point] of points.entries()) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
      throw new Error('Check the position of each outline point.');
    const nextIndex = (index + 1) % points.length;
    const next = points[nextIndex]!;
    // Imported curves can legitimately contain stations closer than the authoring minimum.
    // Keep that resolution while still preventing a move that collapses existing stations.
    const source = sampledSource?.[index];
    const nextSource = sampledSource?.[nextIndex];
    const sourceLength =
      source && nextSource
        ? Math.hypot(nextSource.x - source.x, nextSource.y - source.y)
        : Infinity;
    const minimum = Math.min(0.05, sourceLength * 0.5);
    const gap = Math.hypot(next.x - point.x, next.y - point.y);
    if (gap < Math.max(1e-8, minimum)) throw new OutlineSpacingError(index, gap);
  }
}

export function editWorkspaceOutline(
  piece: WorkspacePatternPiece,
  selectedId: string,
  operation: 'split' | 'delete',
  center: ShirtPoint,
  ratio = 0.5,
  insertedId?: string,
) {
  const ids = [...(piece.outlineVertexIds ?? piece.outline.map((_, i) => `${piece.id}:cut:${i}`))];
  const index = ids.indexOf(selectedId);
  if (index < 0) throw new Error('Choose a point on the outline.');
  const outline = [...piece.outline];
  const curves = piece.outlineCurves ?? [];
  const count = ids.length;
  const span = (c: WorkspaceOutlineCurve) =>
    (ids.indexOf(c.endId) - ids.indexOf(c.startId) + count) % count;
  const step = (c: WorkspaceOutlineCurve) => (index - ids.indexOf(c.startId) + count) % count;
  const times = (c: WorkspaceOutlineCurve) => parameters(c, span(c));
  let outlineCurves = piece.outlineCurves;
  if (operation === 'split') {
    const a = outline[index]!,
      b = outline[(index + 1) % count]!;
    const id = insertedId ?? piece.id + ':cut:' + uuidv4();
    let point = { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
    outlineCurves = outlineCurves?.flatMap((c) => {
      const i = step(c);
      if (i >= span(c)) return [c];
      // Reshaping inserts material samples, not new editable knots.
      if (insertedId?.startsWith(piece.id + ':sample:')) return [];
      const split = splitCubic(
        c,
        outline[ids.indexOf(c.startId)]!,
        outline[ids.indexOf(c.endId)]!,
        times(c),
        i,
        ratio,
        id,
      );
      point = split.point;
      return split.curves;
    });
    ids.splice(index + 1, 0, id);
    outline.splice(index + 1, 0, point);
  } else {
    const left = curves.find((c) => c.endId === selectedId);
    const right = curves.find((c) => c.startId === selectedId);
    const combined =
      left &&
      right &&
      joinCubic(
        outline[ids.indexOf(left.startId)]!,
        outline[index]!,
        outline[ids.indexOf(right.endId)]!,
        left,
        right,
        times(left),
        times(right),
      );
    outlineCurves = outlineCurves?.flatMap((c) => {
      if (c === left || c === right) return c === left && combined ? [combined] : [];
      const i = step(c);
      return i < span(c) ? [{ ...c, parameters: times(c).filter((_, j) => j !== i) }] : [c];
    });
    ids.splice(index, 1);
    outline.splice(index, 1);
  }
  assertPatternOutline(outline);
  return {
    ...piece,
    outline,
    outlineVertexIds: ids,
    outlineCurves,
    sourceCenterMm: piece.sourceCenterMm ?? center,
  };
}

export function sampleWorkspaceCubic(
  a: ShirtPoint,
  b: ShirtPoint,
  c: ShirtPoint,
  d: ShirtPoint,
  t: number,
) {
  const u = 1 - t;
  const sample = (p: number, x: number, y: number, q: number) =>
    u ** 3 * p + 3 * u ** 2 * t * x + 3 * u * t ** 2 * y + t ** 3 * q;
  return { x: sample(a.x, b.x, c.x, d.x), y: sample(a.y, b.y, c.y, d.y) };
}

export function editWorkspaceCurve(
  piece: WorkspacePatternPiece,
  index: number,
  handle: 'startControl' | 'endControl',
  position: ShirtPoint,
  center: ShirtPoint,
) {
  const ids = piece.outlineVertexIds;
  const curves = piece.outlineCurves;
  const existing = curves?.[index];
  if (!ids || !curves || !existing) return piece;
  const curve = { ...existing, [handle]: position };
  const outline = [...piece.outline];
  const start = ids.indexOf(curve.startId);
  const end = ids.indexOf(curve.endId);
  const samples = (end - start + ids.length) % ids.length;
  const times = parameters(curve, samples);
  for (let i = 1; i < samples; i++) {
    outline[(start + i) % ids.length] = sampleWorkspaceCubic(
      outline[start]!,
      curve.startControl,
      curve.endControl,
      outline[end]!,
      times[i]!,
    );
  }
  assertPatternOutline(outline);
  return {
    ...piece,
    outline,
    outlineCurves: curves.map((item, i) => (i === index ? curve : item)),
    sourceCenterMm: piece.sourceCenterMm ?? center,
  };
}

export function replaceWorkspaceArc(
  piece: WorkspacePatternPiece,
  from: number,
  to: number,
  curves: readonly { a: ShirtPoint; b: ShirtPoint; c: ShirtPoint; d: ShirtPoint }[],
  center: ShirtPoint,
  retainVertices = false,
): WorkspacePatternPiece {
  const count = piece.outline.length;
  const ids = piece.outlineVertexIds ?? piece.outline.map((_, i) => `${piece.id}:cut:${i}`);
  const fresh = () => `${piece.id}:cut:${uuidv4()}`;
  const start = from % count;
  const end = to % count > start ? to % count : (to % count) + count;
  const idAt = (offset: number) => (Number.isInteger(offset) ? ids[offset % count]! : fresh());
  const outline: ShirtPoint[] = [curves[0]!.a];
  const nextIds: string[] = [idAt(start)];
  const edited: WorkspaceOutlineCurve[] = [];
  const stations = new Map<number, string>();
  if (retainVertices) {
    for (let i = Math.floor(start) + 1; i < end; i++) {
      stations.set(((i - start) / (end - start)) * curves.length, ids[i % count]!);
    }
  }
  for (const [index, curve] of curves.entries()) {
    const startId = nextIds.at(-1)!;
    const steps = retainVertices
      ? Math.min(
          20,
          Math.max(2, Math.ceil(Math.hypot(curve.d.x - curve.a.x, curve.d.y - curve.a.y) / 0.5)),
        )
      : 20;
    const samples = new Map(
      Array.from({ length: steps - 1 }, (_, i) => [(i + 1) / steps, fresh()] as const),
    );
    for (const [offset, id] of stations) {
      const t = offset - index;
      if (t <= 1e-10 || t >= 1 - 1e-10) continue;
      const same = Math.round(t * steps) / steps;
      if (Math.abs(same - t) < 1e-10) samples.delete(same);
      samples.set(t, id);
    }
    const ordered = [...samples].sort(([a], [b]) => a - b);
    for (const [t, id] of ordered) {
      outline.push(sampleWorkspaceCubic(curve.a, curve.b, curve.c, curve.d, t));
      nextIds.push(id);
    }
    const station = [...stations].find(([t]) => Math.abs(t - index - 1) < 1e-10)?.[1];
    const endId = index + 1 === curves.length ? idAt(end) : station ?? fresh();
    outline.push(curve.d);
    nextIds.push(endId);
    edited.push({
      startId, endId, startControl: curve.b, endControl: curve.c,
      parameters: retainVertices ? [0, ...ordered.map(([t]) => t), 1] : undefined,
    });
  }
  for (let i = Math.floor(end) + 1; i < start + count; i++) {
    outline.push(piece.outline[i % count]!);
    nextIds.push(ids[i % count]!);
  }
  assertPatternOutline(outline, retainVertices ? outline : undefined);
  const retained = new Map(nextIds.map((id, i) => [id, nextIds[(i + 1) % nextIds.length]]));
  const existing = (piece.outlineCurves ?? []).filter(({ startId, endId }) => {
    let i = ids.indexOf(startId);
    const endIndex = ids.indexOf(endId);
    while (i !== endIndex) {
      const next = (i + 1) % count;
      if (retained.get(ids[i]!) !== ids[next]) return false;
      i = next;
    }
    return true;
  });
  const origin = nextIds.indexOf(ids[0]!);
  if (origin > 0) {
    outline.push(...outline.splice(0, origin));
    nextIds.push(...nextIds.splice(0, origin));
  }
  return {
    ...piece,
    sourceCenterMm: piece.sourceCenterMm ?? center,
    outline,
    outlineVertexIds: nextIds,
    outlineCurves: [...existing, ...edited],
  };
}

function ring(points: readonly ShirtPoint[], contourId: string, ids?: readonly string[]) {
  const cumulative: number[] = [];
  let total = 0;
  for (const [i, a] of points.entries()) {
    cumulative.push(total);
    const b = points[(i + 1) % points.length]!;
    total += Math.hypot(a.x - b.x, a.y - b.y);
  }
  const vertices = points.map((pointMm, ordinal) => ({
    ordinal,
    vertexId: ids?.[ordinal] ?? `${contourId}:${ordinal}`,
    pointMm,
    normalizedArc: cumulative[ordinal]! / total,
  }));
  return { contourId, closed: true, vertices, total };
}

function applyImportedOutlineInsertions(
  fixture: ShirtFixture,
  insertions: WorkspacePatternGeometry['outlineInsertions'],
) {
  if (!insertions?.length) return fixture;
  const byPiece = new Map<
    string,
    NonNullable<WorkspacePatternGeometry['outlineInsertions']>[number][]
  >();
  for (const point of insertions) {
    const group = byPiece.get(point.pieceId) ?? [];
    group.push(point);
    byPiece.set(point.pieceId, group);
  }
  const cuts = new Map<string, ShirtFixture['pieces'][number]['contours'][number]>();
  const pieces = fixture.pieces.map((piece) => {
    const additions = byPiece.get(piece.pieceId);
    if (!additions?.length) return piece;
    const source = piece.contours[0];
    const vertices = [...source.vertices];
    for (const { id, startId, endId, ratio } of additions) {
      const index = vertices.findIndex(({ vertexId }) => vertexId === startId);
      const a = vertices[index];
      const b = vertices[(index + 1) % vertices.length];
      if (!a || !b || b.vertexId !== endId || vertices.some(({ vertexId }) => vertexId === id))
        continue;
      const endArc = index === vertices.length - 1 ? 1 : b.normalizedArc;
      vertices.splice(index + 1, 0, {
        ...a,
        vertexId: id,
        pointMm: {
          x: a.pointMm.x + (b.pointMm.x - a.pointMm.x) * ratio,
          y: a.pointMm.y + (b.pointMm.y - a.pointMm.y) * ratio,
        },
        normalizedArc: a.normalizedArc + (endArc - a.normalizedArc) * ratio,
      });
    }
    const cut = { ...source, vertices: vertices.map((v, ordinal) => ({ ...v, ordinal })) };
    cuts.set(piece.pieceId, cut);
    return { ...piece, contours: [cut, ...piece.contours.slice(1)] };
  });
  const expandSide = (side: ShirtFixture['seams'][number]['sideA']) => {
    const cut = cuts.get(side.pieceId);
    if (!cut || cut.contourId !== side.contourId) return side;
    const first = cut.vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds[0]);
    const last = cut.vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds.at(-1));
    if (first < 0 || last < 0) return side;
    const end =
      last < first || (side.range[1] === 1 && last === 0) ? last + cut.vertices.length : last;
    const path = Array.from(
      { length: end - first + 1 },
      (_, index) => cut.vertices[(first + index) % cut.vertices.length]!,
    );
    return {
      ...side,
      vertexIds: path.map(({ vertexId }) => vertexId),
      samples: path.map(({ pointMm }) => pointMm),
    };
  };
  return {
    ...fixture,
    pieces,
    projection: { ...fixture.projection, pieces },
    tableProjection: {
      ...fixture.tableProjection,
      pieces: fixture.tableProjection.pieces.map((piece) => {
        const cut = cuts.get(piece.pieceId);
        return cut
          ? {
              ...piece,
              contours: piece.contours.map((contour) =>
                contour.contourId === cut.contourId ? cut : contour,
              ),
            }
          : piece;
      }),
    },
    seams: fixture.seams.map((seam) => ({
      ...seam,
      sideA: expandSide(seam.sideA),
      sideB: expandSide(seam.sideB),
    })),
  };
}

function applyBoundaryEdits(
  fixture: ShirtFixture,
  edits: readonly WorkspaceBoundaryEdit[] | undefined,
): ShirtFixture {
  if (!edits?.length) return fixture;
  const byKey = new Map(edits.map((edit) => [edit.pieceId + ':' + edit.role, edit]));
  const features = new Map(fixture.pieceFeatures);
  const cuts = new Map<string, ReturnType<typeof ring>>();
  const tablePieces = fixture.tableProjection.pieces.map((piece) => {
    const cut = byKey.get(piece.pieceId + ':cut-boundary');
    const sewing = byKey.get(piece.pieceId + ':sewing-boundary');
    if (!cut && !sewing) return piece;
    const contours = piece.contours.map((contour) => {
      const edit =
        contour.role === 'cut-boundary'
          ? cut
          : contour.role === 'sewing-boundary'
            ? sewing
            : undefined;
      if (!edit) return contour;
      const updated = ring(edit.points, contour.contourId, edit.vertexIds);
      if (contour.role === 'cut-boundary') cuts.set(piece.pieceId, updated);
      return { ...contour, ...updated };
    });
    if (sewing && !contours.some(({ role }) => role === 'sewing-boundary')) {
      const outer = contours[0]!.vertices.map(({ pointMm }) => pointMm);
      if (ringSelfIntersects(sewing.points) || !ringStrictlyInside(sewing.points, outer))
        throw new Error('Keep the sewing line inside the cutting outline.');
      contours.push({
        ...ring(sewing.points, `${piece.pieceId}:sewing`, sewing.vertexIds),
        role: 'sewing-boundary',
      });
    }
    const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
    const feature = cut?.features ?? features.get(key);
    if (feature) {
      const allowance = feature.seamAllowance;
      features.set(key, {
        ...feature,
        seamAllowance: allowance && {
          ...allowance,
          cut: cut?.points ?? allowance.cut,
          sewing: sewing?.points ?? allowance.sewing,
        },
      });
      if (sewing && !allowance) {
        const outer = contours[0]!.vertices.map(({ pointMm }) => pointMm);
        features.set(key, {
          ...feature,
          seamAllowance: {
            cut: outer,
            sewing: sewing.points,
            cutPathId: 1,
            sewingPathId: 14,
          },
        });
      }
    }
    return { ...piece, contours };
  });
  const pieces = fixture.pieces.map((piece) => {
    const cut = cuts.get(piece.pieceId);
    if (!cut) return piece;
    const xs = cut.vertices.map(({ pointMm }) => pointMm.x);
    const ys = cut.vertices.map(({ pointMm }) => pointMm.y);
    const nativeIds = new Set(
      piece.nativeIndices.map((i) => piece.contours[0].vertices[i]?.vertexId),
    );
    return {
      ...piece,
      contours: [{ ...piece.contours[0], ...cut }, ...piece.contours.slice(1)],
      cameraMm: {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
        padding: piece.cameraMm.padding,
      },
      nativeIndices:
        cut.vertices.length === piece.contours[0].vertices.length &&
        cut.vertices.every((v, i) => v.vertexId === piece.contours[0].vertices[i].vertexId)
          ? piece.nativeIndices
          : cut.vertices.flatMap(({ vertexId }, i) => (nativeIds.has(vertexId) ? [i] : [])),
      total: cut.total,
    };
  });
  const piecesById = new Map(pieces.map((piece) => [piece.pieceId, piece]));
  const mapSide = (side: ShirtFixture['seams'][number]['sideA']) => {
    const cut = cuts.get(side.pieceId);
    if (!cut || cut.contourId !== side.contourId || !piecesById.has(side.pieceId)) return side;
    const { vertices, total } = cut;
    const start = vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds[0]);
    const end = vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds.at(-1));
    if (start < 0 || end < 0) return side;
    const station =
      end <= start && (side.crossesOrigin || side.range[1] >= 1 || end < start)
        ? end + vertices.length
        : end;
    const points = Array.from(
      { length: station - start + 1 },
      (_, i) => vertices[(start + i) % vertices.length]!,
    );
    const range = seamWalkRange(vertices, start, station - start, side.trim);
    return {
      ...side,
      range,
      lengthMm: (range[1] - range[0]) * total,
      vertexIds: points.map(({ vertexId }) => vertexId),
      samples: trimSeamSamples(
        points.map(({ pointMm }) => pointMm),
        side.trim,
      ),
    };
  };
  // Keep the material size in the size picker and measuring tools in sync
  // with the working cut. Do not invent a size run for an ungraded piece.
  const gradeContours = new Map(fixture.gradeContours);
  const gradeDimensions = new Map(fixture.gradeDimensions);
  const size = fixture.projection.sizeToken;
  for (const [id, cut] of cuts) {
    const sizes = gradeContours.get(id);
    if (!sizes?.has(size)) continue;
    const points = cut.vertices.map(v => v.pointMm);
    gradeContours.set(id, new Map(sizes).set(size, points));
    gradeDimensions.set(id, new Map(gradeDimensions.get(id)).set(size, gradeDimensionsOf(points)));
  }
  return {
    ...fixture,
    pieces,
    gradeContours,
    gradeDimensions,
    pieceFeatures: features,
    projection: { ...fixture.projection, pieces },
    tableProjection: {
      ...fixture.tableProjection,
      pieces: tablePieces.map((piece) => {
        const moved = piecesById.get(piece.pieceId);
        return cuts.has(piece.pieceId) && moved ? { ...piece, cameraMm: moved.cameraMm } : piece;
      }),
    },
    seams: fixture.seams.map((seam) => ({
      ...seam,
      sideA: mapSide(seam.sideA),
      sideB: mapSide(seam.sideB),
      sideATail: seam.sideATail?.map(mapSide),
      sideBTail: seam.sideBTail?.map(mapSide),
    })),
  };
}

export function applyWorkspacePattern(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
): ShirtFixture {
  return applyGradeOverlays(applyWorkspaceOutlines(fixture, state), state);
}

function applyWorkspaceOutlines(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
): ShirtFixture {
  fixture = applyImportedOutlineInsertions(fixture, state.outlineInsertions);
  if (!state.pieces.length && !state.removed.length && !state.layerGuides?.length)
    return applyBoundaryEdits(fixture, state.boundaryEdits);
  const removed = new Set(state.removed);
  const unverifiedStitchContours = new Set(
    [...fixture.unverifiedStitchContours].filter((id) => !removed.has(id)),
  );
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const pieceDisplayNames = new Map(fixture.pieceDisplayNames);
  const gradeContours = new Map(fixture.gradeContours);
  const gradeDimensions = new Map(fixture.gradeDimensions);
  let rightEdgeM = fixture.pieces.reduce(
    (right, { positionM, cameraMm }) =>
      Math.max(
        right,
        positionM[0] +
          Math.hypot(cameraMm.maxX - cameraMm.minX, cameraMm.maxY - cameraMm.minY) * 0.0005,
      ),
    0.6,
  );
  const newPieces = state.pieces.map((entry) => {
    const { id, name, outline, outlineVertexIds, sewing, features } = entry;
    if (entry.unverifiedStitchContour) unverifiedStitchContours.add(id);
    if (entry.grades) {
      const entries = [
        [fixture.projection.sizeToken, outline] as const,
        ...Object.entries(entry.grades),
      ];
      gradeContours.set(id, new Map(entries));
      gradeDimensions.set(
        id,
        new Map(entries.map(([size, points]) => [size, gradeDimensionsOf(points)])),
      );
    }
    const minX = Math.min(...outline.map(({ x }) => x));
    const maxX = Math.max(...outline.map(({ x }) => x));
    const minY = Math.min(...outline.map(({ y }) => y));
    const maxY = Math.max(...outline.map(({ y }) => y));
    const center = entry.sourceCenterMm ?? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const positionX = rightEdgeM + (center.x - minX) * 0.001;
    rightEdgeM += (maxX - minX) * 0.001 + 0.06;
    const placementSource = collarPlacements(fixture.panelLayout).get(id);
    const originalPlacement =
      placementSource && fixture.pieces.find(({ pieceId }) => pieceId === placementSource.pieceId);
    let positionM: readonly [number, number, number] = [positionX, 1.1, 0.38];
    if (originalPlacement && placementSource) {
      const [x, y, z] = originalPlacement.positionM;
      const r = new Matrix4().makeRotationFromQuaternion(
        new Quaternion().setFromEuler(new Euler(...originalPlacement.rotationRad)),
      ).elements;
      const gap = placementSource.depthM;
      positionM = [x + r[8] * gap, y + r[9] * gap, z + r[10] * gap];
    }
    const cut = ring(outline, `${id}:cut`, outlineVertexIds);
    const nativeIndices = outline.map((_, i) => i);
    const key = patternImportDxfPhaseECadTablePieceKeyV1(id, id);
    const pieceFeature = features ?? {
      pieceLabel: name,
      materialLabel: null,
      quantity: 1,
      grain: null,
      fold: null,
      internal: [],
      notches: [],
      drills: [],
    };
    pieceFeatures.set(key, {
      ...pieceFeature,
      grain: fitWorkspaceGrain(pieceFeature.grain, outline),
      ...(sewing && {
        seamAllowance: { cut: outline, sewing, cutPathId: 1, sewingPathId: 14 },
      }),
    });
    pieceDisplayNames.set(id, name);
    return {
      pieceId: id,
      pieceLineKey: id,
      block: id,
      grainDegrees: features?.grain?.angleDeg ?? 0,
      contours: [{ ...cut, role: 'cut-boundary' as const }],
      sewnContour: sewing && { ...ring(sewing, `${id}:sewing`), role: 'sewing-boundary' as const },
      cameraMm: { minX, minY, maxX, maxY, padding: 20 },
      sourceCenterMm: center,
      positionM,
      rotationRad: originalPlacement?.rotationRad ?? ([0, 0, 0] as const),
      nativeIndices,
      total: cut.total,
    };
  });
  const retained = <P extends { pieceId: string }>(pieces: readonly P[]) =>
    pieces.filter(({ pieceId }) => !removed.has(pieceId));
  const pieces = [...retained(fixture.pieces), ...newPieces];
  const ids = new Set(pieces.map(({ pieceId }) => pieceId));
  const authoredLayers = state.pieces.flatMap(({ id, layer }) =>
    layer && layer.sourceId !== id && ids.has(layer.sourceId) ? [{ pieceId: id, ...layer }] : [],
  );
  return applyBoundaryEdits(
    {
      ...fixture,
      pieces,
      unverifiedStitchContours,
      pieceFeatures,
      pieceDisplayNames,
      gradeContours,
      gradeDimensions,
      seams: fixture.seams.filter((seam) =>
        [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])].every(
          ({ pieceId }) => ids.has(pieceId),
        ),
      ),
      authoredLayers: authoredLayers.length ? authoredLayers : undefined,
      layerGuides: state.layerGuides?.filter(
        ({ a, b }) => ids.has(a.pieceId) && ids.has(b.pieceId),
      ),
      projection: { ...fixture.projection, pieces },
      tableProjection: {
        ...fixture.tableProjection,
        pieces: [
          ...retained(fixture.tableProjection.pieces),
          ...newPieces.map(({ sewnContour, ...piece }) => ({
            ...piece,
            contours: sewnContour ? [...piece.contours, sewnContour] : piece.contours,
          })),
        ],
      },
    },
    state.boundaryEdits,
  );
}

function sewingBoundary(fixture: ShirtFixture, pieceId: string) {
  return fixture.tableProjection.pieces
    .find((piece) => piece.pieceId === pieceId)
    ?.contours.find(({ role }) => role === 'sewing-boundary');
}

export function symmetryCompatible(fixture: ShirtFixture, a: string, b: string) {
  const first = fixture.pieces.find(({ pieceId }) => pieceId === a);
  const second = fixture.pieces.find(({ pieceId }) => pieceId === b);
  const match = first && second && symmetryMatch(first, second);
  if (!match) return false;
  const sewingA = sewingBoundary(fixture, a);
  const sewingB = sewingBoundary(fixture, b);
  if (sewingA || sewingB) {
    if (!sewingA || !sewingB || !symmetryStations(sewingA.vertices, sewingB.vertices, match.map))
      return false;
  }
  const gradesA = fixture.gradeContours.get(a);
  const gradesB = fixture.gradeContours.get(b);
  const sizes = new Set([...(gradesA?.keys() ?? []), ...(gradesB?.keys() ?? [])]);
  sizes.delete(fixture.projection.sizeToken);
  for (const size of sizes) {
    const stations = (points: readonly ShirtPoint[]) =>
      points.map((pointMm, i) => ({ vertexId: String(i), pointMm }));
    const pointsA = gradesA?.get(size),
      pointsB = gradesB?.get(size);
    if (!pointsA || !pointsB || !symmetryStations(stations(pointsA), stations(pointsB), match.map))
      return false;
  }
  return true;
}

type OutlineStation = ShirtFixture['pieces'][number]['contours'][number]['vertices'][number];
export function symmetryContourChanged(
  before: readonly OutlineStation[],
  after: readonly OutlineStation[],
) {
  return (
    before.length !== after.length ||
    before.some((vertex, index) => {
      const current = after[index]!;
      return (
        vertex.vertexId !== current.vertexId ||
        vertex.pointMm.x !== current.pointMm.x ||
        vertex.pointMm.y !== current.pointMm.y
      );
    })
  );
}

function mirroredStations(
  vertices: readonly OutlineStation[],
  target: readonly OutlineStation[],
  match: NonNullable<ReturnType<typeof symmetryStations>>,
  id: string,
) {
  const ids = new Map(match.vertices);
  const reflected = vertices.map(({ vertexId, pointMm }) => {
    const counterpart = ids.get(vertexId) ?? `${id}:sym:${vertexId}`;
    ids.set(vertexId, counterpart);
    return { id: counterpart, point: match.map(pointMm) };
  });
  if (match.reversed) reflected.reverse();
  const start = reflected.findIndex((entry) => entry.id === target[0]!.vertexId);
  if (start > 0) reflected.push(...reflected.splice(0, start));
  return {
    ids,
    points: reflected.map(({ point }) => point),
    vertexIds: reflected.map((entry) => entry.id),
  };
}

export function syncSymmetryContours(
  previous: ShirtFixture,
  updated: ShirtFixture,
  state: WorkspacePatternGeometry,
  existing: readonly SymmetryLink[],
  priorState: WorkspacePatternGeometry = state,
) {
  assertGradeLocks(previous, updated, priorState, state);
  let next = state;
  for (const { a, b } of existing) {
    if (!state.symmetryLinks?.some((link) => link.a === a && link.b === b)) continue;
    const priorA = previous.pieces.find(({ pieceId }) => pieceId === a);
    const priorB = previous.pieces.find(({ pieceId }) => pieceId === b);
    const updatedA = updated.pieces.find(({ pieceId }) => pieceId === a);
    const updatedB = updated.pieces.find(({ pieceId }) => pieceId === b);
    if (!priorA || !priorB || !updatedA || !updatedB)
      throw new Error('Unlink the mirrored pieces before removing a piece.');
    const aChanged = symmetryContourChanged(
      priorA.contours[0].vertices,
      updatedA.contours[0].vertices,
    );
    const bChanged = symmetryContourChanged(
      priorB.contours[0].vertices,
      updatedB.contours[0].vertices,
    );
    if (aChanged && bChanged && !symmetryMatch(updatedA, updatedB))
      throw new Error('Unlink this pair before changing the two outlines independently.');
    if (aChanged !== bChanged) {
      const source = aChanged ? updatedA : updatedB;
      const target = aChanged ? priorB : priorA;
      const match = symmetryMatch(aChanged ? priorA : priorB, target);
      if (!match) throw new Error('Restore the original mirrored outlines or unlink this pair.');
      const { ids, points, vertexIds } = mirroredStations(
        source.contours[0].vertices,
        target.contours[0].vertices,
        match,
        target.pieceId,
      );
      const sourceEntry = state.pieces.find(({ id }) => id === source.pieceId);
      const targetEntry = state.pieces.find(({ id }) => id === target.pieceId);
      if (
        targetEntry &&
        !state.boundaryEdits?.some(
          ({ pieceId, role }) => pieceId === target.pieceId && role === 'cut-boundary',
        )
      ) {
        const outlineCurves = sourceEntry?.outlineCurves?.flatMap((curve) => {
          const first = ids.get(curve.startId),
            last = ids.get(curve.endId);
          if (!first || !last || !vertexIds.includes(first) || !vertexIds.includes(last)) return [];
          return [
            {
              startId: match.reversed ? last : first,
              endId: match.reversed ? first : last,
              parameters: match.reversed
                ? curve.parameters?.map((t) => 1 - t).reverse()
                : curve.parameters,
              startControl: match.map(match.reversed ? curve.endControl : curve.startControl),
              endControl: match.map(match.reversed ? curve.startControl : curve.endControl),
            },
          ];
        });
        next = {
          ...next,
          pieces: next.pieces.map((entry) =>
            entry.id === target.pieceId
              ? {
                  ...entry,
                  outline: points,
                  outlineVertexIds: vertexIds,
                  outlineCurves,
                  sourceCenterMm: target.sourceCenterMm,
                }
              : entry,
          ),
        };
      } else {
        next = saveWorkspaceBoundaries(next, [
          { pieceId: target.pieceId, role: 'cut-boundary', points, vertexIds },
        ]);
      }
    }
    const beforeA = sewingBoundary(previous, a),
      beforeB = sewingBoundary(previous, b);
    const afterA = sewingBoundary(updated, a),
      afterB = sewingBoundary(updated, b);
    const sewA = symmetryContourChanged(beforeA?.vertices ?? [], afterA?.vertices ?? []);
    const sewB = symmetryContourChanged(beforeB?.vertices ?? [], afterB?.vertices ?? []);
    if (sewA && sewB && !symmetryCompatible(updated, a, b))
      throw new Error('Unlink the pair before changing separate sewing outlines independently.');
    if (sewA !== sewB) {
      const sourceBefore = sewA ? beforeA : beforeB;
      const target = sewA ? beforeB : beforeA;
      const source = sewA ? afterA : afterB;
      const guide = symmetryMatch(sewA ? priorA : priorB, sewA ? priorB : priorA);
      const match =
        guide &&
        sourceBefore &&
        target &&
        symmetryStations(sourceBefore.vertices, target.vertices, guide.map);
      if (!match || !target || !source)
        throw new Error('Unlink the pair before changing its sewing boundary.');
      const targetId = sewA ? b : a;
      const { points, vertexIds } = mirroredStations(
        source.vertices,
        target.vertices,
        match,
        targetId,
      );
      next = saveWorkspaceBoundaries(next, [
        { pieceId: targetId, role: 'sewing-boundary', points, vertexIds },
      ]);
    }
    if (savedGradeSheet(state, a) || savedGradeSheet(state, b)) {
      const first = changedGradeSizes(previous, updated, a);
      const second = changedGradeSizes(previous, updated, b);
      if (first.length && second.length) {
        if (!symmetryCompatible(updated, a, b)) {
          throw new Error('Unlink the pair before grading the two outlines independently.');
        }
      } else if (first.length || second.length) {
        next = first.length
          ? mirrorGrades(previous, updated, next, a, b, first)
          : mirrorGrades(previous, updated, next, b, a, second);
      }
      continue;
    }
    const gradeChanged = (id: string) =>
      priorState.pieces.find((entry) => entry.id === id)?.grades !==
      state.pieces.find((entry) => entry.id === id)?.grades;
    const gradeA = gradeChanged(a),
      gradeB = gradeChanged(b);
    if (gradeA && gradeB && !symmetryCompatible(updated, a, b))
      throw new Error('Unlink the pair before grading the two outlines independently.');
    if (gradeA !== gradeB) {
      const editedId = gradeA ? a : b;
      const targetId = gradeA ? b : a;
      const match = symmetryMatch(gradeA ? priorA : priorB, gradeA ? priorB : priorA);
      if (!match || !state.pieces.some(({ id }) => id === targetId))
        throw new Error(
          'Unlink the pair before editing a grade that belongs to an imported pattern.',
        );
      const grades = state.pieces.find(({ id }) => id === editedId)?.grades;
      const reflected =
        grades &&
        Object.fromEntries(
          Object.entries(grades).map(([size, outline]) => [
            size,
            (match.reversed ? [...outline].reverse() : outline).map(match.map),
          ]),
        );
      next = {
        ...next,
        pieces: next.pieces.map((entry) =>
          entry.id === targetId ? { ...entry, grades: reflected } : entry,
        ),
      };
    }
  }
  return next;
}
