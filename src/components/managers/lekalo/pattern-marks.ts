import { z } from 'zod';
import { pocketPoints, recipeSchema, stitchOffset, type Recipe } from './internal-recipe';
import { pairSchema, syncStations, type StationPair } from './internal-pairs';
import { sourceKeys } from './internal-source';
import { recoverContour } from './contour-storage';
import type { InternalFeature } from 'lib/pattern-import/types';
import { wsLocal } from 'lib/workspace/storage';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  formatPatternImportDxfPhaseEMeasurementValueV1,
  type PatternImportDxfPhaseEMeasurementUnitV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { edgeLengthSpan } from './edge-length';
import { waistbandSchema, type Waistband } from './waistband';
import { garmentLabelSchema, labelCorners, type GarmentLabel } from './garment-label';
import {
  reinforcementLabel,
  reinforcementPath,
  reinforcementSchema,
  reinforcementShape,
  type Reinforcement,
} from './reinforcement';
import {
  hardwareFootprint,
  hardwareSchema,
  lacingRoutes,
  lacingSchema,
  type Hardware,
  type Lacing,
} from './hardware';
import { buttonRowSchema, type ButtonRow } from './button-finishing';
import { stitchFinishSchema, type StitchFinish } from './stitch-finish';
import { trimSeamSamples, type SeamEndTrim } from './seam-span';
import { allowanceCutSpan, allowanceStations, bindStitchNotch, moveAllowanceNotch } from './seam-allowance';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtPoint,
  type ShirtWorkspaceRef,
} from './fixture';
import { previewShirtSeamSpan, shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import {
  notchDistanceSchema,
  notchStitchRun,
  stitchingStation,
  type NotchDistance,
} from './notch-distance';
import { closestOnPolyline, signedArea } from 'lib/pattern-import/write/geom';
import { placementSchema, type PieceHold, type PieceAction } from './piece-hold';
import { cellMm } from './piece-mesh';
import { ironSchema, mapIron, type Iron } from './iron';
import { clothFoldSchema, type ClothFold } from './cloth-fold';
import type { FoldKind } from 'lib/folds';
import {
  applyPointLineBindings,
  boundaryReferencePath,
  pointLineBindingsSchema,
  bindingReferences,
  type PointLineBinding,
  type PointLineReference,
  type ReferencePath,
} from './point-line-binding';

export const internalCurveSamplesPerSegment = 12;
export const maximumPatternMarkPoints = 256;
export const internalMarkModes = ['line', 'curve', 'polygon', 'rectangle', 'ellipse'] as const;
export const constructionMarkModes = ['grainline', 'cut-fold', 'notch', 'drill'] as const;
export type ConstructionMarkMode = (typeof constructionMarkModes)[number];
export type InternalMarkMode = (typeof internalMarkModes)[number];
export type PatternMarkMode =
  | InternalMarkMode
  | ConstructionMarkMode
  | 'measure-point'
  | 'measure-line'
  | 'measure-edge'
  | 'callout'
  | 'pin'
  | 'topstitch-edge'
  | 'hardware'
  | 'lacing'
  | 'label';
export { notchDistanceSchema, type NotchDistance };

export type PatternMark = Readonly<{
  id: string;
  pieceId: string;
  mode: PatternMarkMode;
  /** In-place override of one source feature. Never deduplicate by coordinates. */
  internalSource?: string;
  stationPair?: StationPair;
  internalRecipe?: Recipe;
  selectionGroup?: string;
  linkedMirror?: { sourceId: string; axisId: string };
  points: readonly ShirtPoint[];
  text?: string;
  stitchMm?: number;
  clothFold?: ClothFold;
  iron?: Iron;
  meshMm?: number;
  skipFitting?: true;
  hold?: PieceAction;
  foldGuide?: boolean;
  techCardFoldKey?: string;
  techCardFoldKind?: FoldKind;
  foldAtSeam?: { seamId: string; side: 'a' | 'b'; toward: 'inside' };
  stitchFinish?: StitchFinish;
  tangentFractions?: readonly (ShirtPoint | null)[];
  incomingTangentFractions?: readonly (ShirtPoint | null)[];
  seamTrim?: SeamEndTrim;
  stitchOn?: 'sewing' | 'cut';
  edgeFraction?: number;
  notchDistance?: NotchDistance;
  offsetMm?: number;
  /** the collar fall's offset counts from the neck seam (older marks: from the cut) */
  offsetFrom?: 'seam';
  edges?: readonly [string, string];
  pinScope?: 'box' | 'lasso' | 'piece';
  drillDiameterMm?: number;
  placementKind?: 'drill' | 'landmark' | 'button' | 'buttonhole';
  placementSizeMm?: number;
  buttonRow?: ButtonRow;
  hardware?: Hardware;
  lacing?: Lacing;
  reinforcement?: Reinforcement;
  garmentLabel?: GarmentLabel;
  waistband?: Waistband;
  guideline?: boolean;
  beginsOnEdge?: boolean;
  pointBindings?: readonly PointLineBinding[];
}>;

export function pinBox(a: ShirtPoint, b: ShirtPoint) {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
}

type Piece = ShirtFixture['pieces'][number];

export function toPieceFraction(piece: Piece, { x, y }: ShirtPoint): ShirtPoint {
  const box = piece.cameraMm;
  return { x: (x - box.minX) / (box.maxX - box.minX), y: (y - box.minY) / (box.maxY - box.minY) };
}
export function fromPieceFraction(piece: Piece, { x, y }: ShirtPoint): ShirtPoint {
  const box = piece.cameraMm;
  return { x: box.minX + x * (box.maxX - box.minX), y: box.minY + y * (box.maxY - box.minY) };
}

export const patternMarksKey = (fixture: ShirtWorkspaceRef) =>
  `lekalo:shirt-pattern-marks:1:${shirtWorkspaceIdentity(fixture)}`;

export function canLinkPatternMark(
  mark: Pick<
    PatternMark,
    | 'mode'
    | 'placementKind'
    | 'clothFold'
    | 'iron'
    | 'meshMm'
    | 'skipFitting'
    | 'hold'
    | 'foldGuide'
    | 'reinforcement'
    | 'waistband'
    | 'buttonRow'
  >,
) {
  return (
    !mark.skipFitting &&
    !mark.hold &&
    !mark.meshMm &&
    !mark.iron &&
    !mark.clothFold &&
    !mark.foldGuide &&
    !mark.reinforcement &&
    !mark.waistband &&
    !mark.buttonRow &&
    (internalMarkModes.some((mode) => mode === mark.mode) ||
      (mark.mode === 'drill' &&
        (!mark.placementKind || ['drill', 'landmark'].includes(mark.placementKind))))
  );
}

export function canOrientLine(
  mark: Pick<PatternMark, 'mode' | 'points' | 'tangentFractions' | 'incomingTangentFractions'>,
) {
  return (
    mark.mode === 'line' &&
    mark.points.length === 2 &&
    !mark.tangentFractions?.some(Boolean) &&
    !mark.incomingTangentFractions?.some(Boolean) &&
    (mark.points[0]!.x !== mark.points[1]!.x || mark.points[0]!.y !== mark.points[1]!.y)
  );
}

export function canReferencePatternLine(mark: PatternMark) {
  return (
    mark.internalRecipe?.kind !== 'topstitch' &&
    canLinkPatternMark(mark) &&
    internalMarkModes.some((mode) => mode === mark.mode) &&
    mark.points.length >= (mark.mode === 'polygon' ? 3 : 2)
  );
}

export function patternReferences(m: PatternMark) {
  const references = (m.pointBindings ?? []).flatMap(bindingReferences);
  if (m.internalRecipe?.kind === 'topstitch') references.push(m.internalRecipe.reference);
  if (m.linkedMirror)
    references.push(
      { kind: 'mark', markId: m.linkedMirror.sourceId },
      { kind: 'mark', markId: m.linkedMirror.axisId },
    );
  return references;
}
const linkId = z.string().min(1);
export const constructionLinkFields = {
  internalSource: linkId.optional(),
  stationPair: pairSchema.optional(),
  internalRecipe: recipeSchema.optional(),
  selectionGroup: linkId.max(128).optional(),
  linkedMirror: z.strictObject({ sourceId: linkId, axisId: linkId }).optional(),
};
const constructionLinks = z.object(constructionLinkFields);

export function hasConstructionLinks(mark: PatternMark) {
  return mark && Object.keys(constructionLinkFields).some((key) => Object.hasOwn(mark, key));
}

export function derivedLine(mark: PatternMark) {
  return !!mark.linkedMirror || mark.internalRecipe?.kind === 'topstitch';
}

export function canPositionMark(mark: PatternMark) {
  return canLinkPatternMark(mark) && !derivedLine(mark) && mark.internalRecipe?.kind !== 'pleat';
}

// Both stores must keep the construction, including references that are
// implicit in a row of stitches or a mirrored line.
export function validateMarkRelations(marks: readonly PatternMark[]) {
  syncStations([], marks);
  const indexed = new Map(marks.map((m) => [m.id, m]));
  if (indexed.size !== marks.length) throw Error('Each drawing needs its own identifier.');
  const sources = new Set<string>();
  for (const m of marks) {
    if (!hasConstructionLinks(m)) continue;
    if (!constructionLinks.safeParse(m).success)
      throw Error('Open the internal drawing in the editor that saved it.');
    const source = (id: string) => {
      const target = indexed.get(id);
      return target && target.pieceId === m.pieceId && canReferencePatternLine(target);
    };
    const recipe = m.internalRecipe;
    if (
      recipe?.kind === 'pocket' &&
      (m.mode !== 'polygon' ||
        !m.points.length ||
        recipe.corner > Math.min(recipe.width / 2, recipe.height))
    )
      throw Error('Check the pocket shape and corner size.');
    if (recipe?.kind === 'pleat' && m.mode !== 'line') throw Error('Check the pleat lines.');
    if (
      recipe?.kind === 'topstitch' &&
      (!m.stitchMm ||
        m.mode !== 'line' ||
        m.pointBindings?.length ||
        (recipe.reference.kind === 'mark' && !source(recipe.reference.markId)))
    )
      throw Error('Missing topstitch reference.');
    if (
      m.linkedMirror &&
      (m.linkedMirror.sourceId === m.linkedMirror.axisId ||
        !source(m.linkedMirror.axisId) ||
        !source(m.linkedMirror.sourceId) ||
        !['polygon', 'line'].includes(m.mode) ||
        m.pointBindings?.length ||
        recipe)
    )
      throw Error('Check the line and axis of the linked mirror.');
    if (m.internalSource) {
      const key = JSON.stringify([m.pieceId, m.internalSource]);
      const drill = m.mode === 'drill';
      if (
        sources.has(key) ||
        !canLinkPatternMark(m) ||
        m.guideline ||
        !m.internalSource.startsWith(drill ? 'drill/' : 'internal/') ||
        (drill
          ? m.points.length !== 1
          : !['line', 'polygon', 'curve'].includes(m.mode) ||
            m.points.length < (m.mode === 'polygon' ? 3 : 2))
      )
        throw Error('Invalid or duplicate internal line source.');
      sources.add(key);
    }
  }
  if (!marks.some((m) => patternReferences(m).length)) return;
  const dependencies = new Map(marks.map(({ id }) => [id, 0]));
  const dependants = new Map<string, string[]>();

  for (const mark of marks) {
    for (const binding of mark.pointBindings ?? []) {
      if (!canLinkPatternMark(mark) || binding.index >= mark.points.length)
        throw new Error('A point binding refers to an unknown control point.');
    }
    for (const reference of patternReferences(mark)) {
      if (reference.kind !== 'mark' || !dependencies.has(reference.markId)) continue;
      const linked = dependants.get(reference.markId) ?? [];
      linked.push(mark.id);
      dependants.set(reference.markId, linked);
      dependencies.set(mark.id, dependencies.get(mark.id)! + 1);
    }
  }

  const ready = [...dependencies].filter(([, count]) => count === 0).map(([id]) => id);
  for (let cursor = 0; cursor < ready.length; cursor++) {
    for (const target of dependants.get(ready[cursor]!) ?? []) {
      const remaining = dependencies.get(target)! - 1;
      dependencies.set(target, remaining);
      if (remaining === 0) ready.push(target);
    }
  }
  if (ready.length !== dependencies.size)
    throw new Error('The saved project contains circular point bindings.');
}

export function patternBindingDependsOn(
  marks: readonly PatternMark[],
  sourceId: string,
  targetId: string,
  visited = new Set<string>(),
): boolean {
  if (sourceId === targetId) return true;
  if (visited.has(sourceId)) return false;
  visited.add(sourceId);
  const source = marks.find((m) => m.id === sourceId);
  return (
    !!source &&
    patternReferences(source).some(
      (reference) =>
        reference.kind === 'mark' &&
        patternBindingDependsOn(marks, reference.markId, targetId, visited),
    )
  );
}

// Keep the source edge ranges through transforms. An array index or a displayed
// name is not an identity: two placket lines can be identical in length.
function sourcePath(feature: InternalFeature) {
  if (feature.closed || !feature.ranges.length || feature.origin === 'operator') return;
  return JSON.stringify([feature.origin, ...feature.ranges.map((r) => [r.path, r.from, r.to])]);
}

export function internalReference(
  fixture: ShirtFixture,
  feature: InternalFeature,
): PointLineReference | undefined {
  if (feature.closed) return;
  if (
    feature.origin === 'operator' &&
    'authoredMarkId' in feature &&
    typeof feature.authoredMarkId === 'string'
  )
    return { kind: 'mark', markId: feature.authoredMarkId };
  const path = sourcePath(feature);
  if (path)
    return { kind: 'internal', source: fixture.sha256, size: fixture.projection.sizeToken, path };
}

export function patternBindingReference(
  fixture: ShirtFixture,
  pieceId: string,
  reference: PointLineReference,
  visiting = new Set<string>(),
): ReferencePath | undefined {
  if (reference.kind === 'boundary') return boundaryReferencePath(fixture, pieceId, reference);
  if (reference.kind === 'internal') {
    if (fixture.sha256 !== reference.source || fixture.projection.sizeToken !== reference.size)
      return;
    const matches = shirtConstructionFeatures(fixture, pieceId)?.internal.filter(
      (feature) => sourcePath(feature) === reference.path,
    );
    return matches?.length === 1 ? { points: matches[0]!.pts } : undefined;
  }
  const mark = fixture.authoredPatternMarks?.find(({ id }) => id === reference.markId);
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  if (
    !mark ||
    !piece ||
    mark.pieceId !== pieceId ||
    !canReferencePatternLine(mark) ||
    visiting.has(mark.id) ||
    visiting.size >= 64
  )
    return;
  const controls = patternMarkControls(fixture, mark, visiting);
  if (controls.results.some(({ geometry }) => !geometry)) return;
  const points = markPath(fixture, {
    ...mark,
    pointBindings: undefined,
    linkedMirror: undefined,
    internalRecipe: undefined,
    points: controls.points.map((point) => toPieceFraction(piece, point)),
  });
  return { points };
}

export function patternMarkControls(
  fixture: ShirtFixture,
  mark: PatternMark,
  visiting = new Set<string>(),
) {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
  if (mark.linkedMirror) {
    const path = (markId: string) =>
      patternBindingReference(fixture, mark.pieceId, { kind: 'mark', markId }, visiting)?.points;
    visiting.add(mark.id);
    try {
      const axis = path(mark.linkedMirror.axisId),
        source = path(mark.linkedMirror.sourceId);
      const a = axis?.[0],
        b = axis?.[1];
      if (!source?.length || axis?.length !== 2 || !a || !b) return { points: [], results: [] };
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = dx * dx + dy * dy;
      if (d < 1e-10) return { points: [], results: [] };
      const points = (mark.mode === 'polygon' ? source.slice(0, -1) : source).map((q) => {
        const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / d;
        return { x: 2 * (a.x + t * dx) - q.x, y: 2 * (a.y + t * dy) - q.y };
      });
      return { points, results: [] };
    } finally {
      visiting.delete(mark.id);
    }
  }
  const raw = piece ? mark.points.map((point) => fromPieceFraction(piece, point)) : [];
  const points =
    mark.internalRecipe?.kind === 'pocket' && raw[0]
      ? pocketPoints(raw[0], mark.internalRecipe)
      : raw;
  if (mark.internalRecipe?.kind === 'topstitch') {
    const { reference, distance } = mark.internalRecipe;
    const source = patternBindingReference(fixture, mark.pieceId, reference, visiting);
    return { points: source ? stitchOffset(source.points, distance) : [], results: [] };
  }
  if (!mark.pointBindings?.length) return { points, results: [] };
  visiting.add(mark.id);
  try {
    return applyPointLineBindings(points, mark.pointBindings, (reference) =>
      patternBindingReference(fixture, mark.pieceId, reference, visiting),
    );
  } finally {
    visiting.delete(mark.id);
  }
}

function notchAllowanceProfile(fixture: ShirtFixture, pieceId: string) {
  const width = fixture.authoredAllowances?.get(pieceId);
  return (
    fixture.allowanceProfiles?.get(pieceId) ??
    (width !== undefined && !fixture.authoredFinishes?.has(pieceId)
      ? { defaultMm: width, edges: [], corners: [] }
      : undefined)
  );
}

export function notchCutSpan(
  fixture: ShirtFixture,
  piece: Piece,
  edges: readonly [string, string],
) {
  const vertices = piece.contours[0].vertices;
  const source = edgeLengthSpan(vertices, ...edges)?.map(({ pointMm }) => pointMm);
  if (!source) return;
  const profile = notchAllowanceProfile(fixture, piece.pieceId);
  const features = shirtConstructionFeatures(fixture, piece.pieceId);
  if (!profile || !features?.seamAllowance) return source;
  const table = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === piece.pieceId);
  const { sewing, cut } = features.seamAllowance;
  const stations = allowanceStations(table, vertices, sewing);
  return allowanceCutSpan(
    source,
    vertices.map(({ pointMm }) => pointMm),
    stations,
    cut,
    profile,
    features.fold ?? undefined,
  );
}

function notchRing(fixture: ShirtFixture, piece: Piece) {
  const { pieceId } = piece;
  const custom =
    notchAllowanceProfile(fixture, pieceId) &&
    shirtConstructionFeatures(fixture, pieceId)?.seamAllowance;
  return custom?.cut ?? piece.contours[0].vertices.map((v) => v.pointMm);
}

export function notchStitchSpan(
  fixture: ShirtFixture,
  piece: Piece,
  edges: readonly [string, string],
) {
  const sewing = shirtStitchingContour(fixture, piece.pieceId);
  const cut = notchCutSpan(fixture, piece, edges);
  if (sewing && cut) return notchStitchRun(notchRing(fixture, piece), sewing, cut);
}

export function markPath(fixture: ShirtFixture, mark: PatternMark): readonly ShirtPoint[] {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
  if (!piece) return [];
  if (mark.reinforcement?.edge)
    return reinforcementPath(fixture, mark.pieceId, mark.reinforcement.edge);
  if (
    (mark.mode === 'notch' ||
      mark.mode === 'cut-fold' ||
      mark.mode === 'topstitch-edge' ||
      mark.waistband?.construction === 'cut-on') &&
    mark.edges
  ) {
    const [from, to] = mark.edges;
    const ring = piece.contours[0].vertices;
    const start = ring.findIndex(({ vertexId }) => vertexId === from);
    const end = ring.findIndex(({ vertexId }) => vertexId === to);
    // Keep a fractional notch on the original span even when an intermediate
    // vertex splits the edge. A longer cut would otherwise shift it along
    // the seam as well as across the allowance. Explicit cut distances stay
    // measured on the cut, and imported independent sewing stays independent.
    const fractional = mark.mode === 'notch' && !mark.notchDistance &&
      mark.stitchOn === undefined && start >= 0 && end >= 0 && start !== end;
    const net = fractional && shirtConstructionFeatures(fixture, piece.pieceId)?.seamAllowance?.sewing;
    const onNet = net && net.length === ring.length && net.every((p,i) =>
      Math.hypot(p.x - ring[i]!.pointMm.x, p.y - ring[i]!.pointMm.y) < 1e-6);
    const notchEdge = fractional &&
      (onNet || (end === (start + 1) % ring.length && !mark.seamTrim));
    let fixed = mark.mode === 'notch' ? mark.notchDistance : undefined;
    const samples = fixed
      ? notchCutSpan(fixture, piece, mark.edges)
      : notchEdge
        ? trimSeamSamples(
            (start < end ? ring.slice(start,end+1) : [...ring.slice(start),...ring.slice(0,end+1)])
              .map(v => v.pointMm),
            mark.seamTrim,
          )
        : undefined;
    const span = samples
      ? { samples, lengthMm: polylineLength(samples) }
      : fixed
        ? undefined
        : previewShirtSeamSpan(
            fixture,
            {
              pieceId: piece.pieceId,
              from,
              to,
              crossesOrigin: start > end,
              trim: mark.seamTrim,
            },
            mark.stitchOn,
          );
    if (!span || span.lengthMm <= 1e-8) return [];
    if (fixed?.stitching) {
      const sewing = shirtStitchingContour(fixture, piece.pieceId);
      const mm = sewing && stitchingStation(notchRing(fixture, piece), sewing, span.samples, fixed);
      if (mm === undefined) return [];
      fixed = { from: 'start', mm };
    }
    if (mark.mode === 'topstitch-edge' || mark.waistband?.construction === 'cut-on') {
      const offset = mark.offsetMm ?? 3;
      const casingRow =
        mark.waistband?.construction === 'cut-on' ||
        mark.stitchFinish?.groupId?.startsWith('waistband:');
      const margin = Math.min(casingRow ? 1 : offset * 1.7, span.lengthMm / 4);
      const winding = Math.sign(signedArea(ring.map(({ pointMm }) => pointMm)));
      const step = Math.max(1, Math.ceil((span.lengthMm - margin * 2) / 5));
      let segment = 1;
      let startMm = 0;
      const result: ShirtPoint[] = [];
      for (let i = 0; i <= step; i++) {
        const at = margin + ((span.lengthMm - margin * 2) * i) / step;
        let a = span.samples[segment - 1]!,
          b = span.samples[segment]!;
        let mm = Math.hypot(b.x - a.x, b.y - a.y);
        while (segment < span.samples.length - 1 && startMm + mm < at) {
          startMm += mm;
          segment++;
          a = span.samples[segment - 1]!;
          b = span.samples[segment]!;
          mm = Math.hypot(b.x - a.x, b.y - a.y);
        }
        const t = (at - startMm) / mm;
        result.push({
          x: a.x + (b.x - a.x) * t - ((b.y - a.y) / mm) * offset * winding,
          y: a.y + (b.y - a.y) * t + ((b.x - a.x) / mm) * offset * winding,
        });
      }
      return result;
    }
    if (mark.mode === 'cut-fold') return [span.samples[0]!, span.samples.at(-1)!];
    if (fixed && fixed.mm > span.lengthMm + 1e-8) return [];
    let remaining = fixed
      ? fixed.from === 'start'
        ? fixed.mm
        : Math.max(0, span.lengthMm - fixed.mm)
      : (mark.edgeFraction ?? 0.5) * span.lengthMm;
    for (let i = 1; i < span.samples.length; i++) {
      const a = span.samples[i - 1]!,
        b = span.samples[i]!;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length <= 1e-8) continue;
      if (remaining <= length + 1e-8 || i === span.samples.length - 1) {
        const t = Math.min(1, remaining / length);
        const base = { x: a.x + t * dx, y: a.y + t * dy };
        const winding = Math.sign(signedArea(ring.map(({ pointMm }) => pointMm)));
        return [
          base,
          { x: base.x - ((4 * dy) / length) * winding, y: base.y + ((4 * dx) / length) * winding },
        ];
      }
      remaining -= length;
    }
  }
  if (mark.mode === 'measure-edge' && mark.edges)
    return (
      previewShirtSeamSpan(fixture, {
        pieceId: piece.pieceId,
        from: mark.edges[0],
        to: mark.edges[1],
      })?.samples ?? []
    );
  const { points } = patternMarkControls(fixture, mark);
  const [a, b] = points;
  if (mark.mode === 'pin') {
    if (mark.pinScope === 'piece') {
      const vertices = piece.contours[0].vertices;
      return [...vertices.map(({ pointMm }) => pointMm), vertices[0]!.pointMm];
    }
    if (mark.pinScope === 'box' && a && b) return pinBox(a, b);
    if (mark.pinScope === 'lasso' && a) return [...points, a];
  }
  if (!a || !b) return points;
  if (
    (mark.tangentFractions?.some(Boolean) || mark.incomingTangentFractions?.some(Boolean)) &&
    ['line', 'polygon'].includes(mark.mode)
  ) {
    const ring = mark.mode === 'polygon' ? [...points, a] : points;
    const { minX, maxX, minY, maxY } = piece.cameraMm;
    const vector = (index: number, incoming = false) => {
      const vectors = incoming
        ? mark.incomingTangentFractions ?? mark.tangentFractions
        : mark.tangentFractions;
      const t = vectors?.[index % points.length];
      return t ? { x: t.x * (maxX - minX), y: t.y * (maxY - minY) } : undefined;
    };
    const sampled = [a];
    for (let i = 1; i < ring.length; i++) {
      const p = ring[i - 1]!,
        q = ring[i]!;
      const first = vector(i - 1),
        last = vector(i, true);
      if (!first && !last) {
        sampled.push(q);
        continue;
      }
      const c1 = first ? { x: p.x + first.x, y: p.y + first.y } : p;
      const c2 = last ? { x: q.x - last.x, y: q.y - last.y } : q;
      for (let step = 1; step <= internalCurveSamplesPerSegment; step++) {
        const t = step / internalCurveSamplesPerSegment;
        const u = 1 - t;
        sampled.push({
          x: u ** 3 * p.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * q.x,
          y: u ** 3 * p.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * q.y,
        });
      }
    }
    return sampled;
  }
  if (mark.mode === 'polygon') return [...points, a];
  if (mark.mode === 'curve') {
    const samples = [a];
    for (let i = 0; i + 1 < points.length; i++) {
      const start = points[i]!;
      const end = points[i + 1]!;
      const previous = points[i - 1] ?? start;
      const following = points[i + 2] ?? end;
      for (let step = 1; step <= internalCurveSamplesPerSegment; step++) {
        const t = step / internalCurveSamplesPerSegment;
        const value = (p: number, x: number, y: number, q: number) =>
          x + (t * (y - p + t * (2 * p - 5 * x + 4 * y - q + t * (3 * (x - y) + q - p)))) / 2;
        samples.push({
          x: value(previous.x, start.x, end.x, following.x),
          y: value(previous.y, start.y, end.y, following.y),
        });
      }
    }
    return samples;
  }
  if (mark.mode === 'rectangle') return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
  if (mark.mode === 'ellipse') {
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const rx = Math.abs(b.x - a.x) / 2;
    const ry = Math.abs(b.y - a.y) / 2;
    return Array.from({ length: 49 }, (_, index) => {
      const t = (index / 48) * 2 * Math.PI;
      return { x: center.x + rx * Math.cos(t), y: center.y + ry * Math.sin(t) };
    });
  }
  return points;
}

export function markLabel(
  mark: PatternMark,
  points: readonly ShirtPoint[],
  unit: PatternImportDxfPhaseEMeasurementUnitV1 = 'mm',
) {
  if (mark.stitchMm) return `${mark.stitchFinish?.technique ?? 'Topstitch'} · ${mark.stitchMm} mm`;
  if (mark.mode === 'callout') return mark.text;
  if (mark.foldAtSeam) return 'Fold inside';
  if (mark.mode === 'pin') {
    if (mark.pinScope === 'piece') return 'Pinned pattern';
    return mark.pinScope ? 'Pinned area' : 'Pin';
  }
  if (mark.mode === 'grainline') return 'Grainline';
  if (mark.mode === 'cut-fold') return 'Cut on fold';
  if (mark.mode === 'notch') return 'Notch';
  if (mark.mode === 'drill') {
    if (mark.placementKind === 'landmark') return mark.text || 'Landmark';
    if (mark.placementKind === 'button') return 'Button position';
    if (mark.placementKind === 'buttonhole') return 'Buttonhole position';
    return mark.placementKind ? 'Drill hole' : 'Drill mark';
  }
  const display = (mm: number) =>
    formatPatternImportDxfPhaseEMeasurementValueV1(mm, unit).formatted;
  const first = points[0];
  if (mark.mode === 'measure-point' && first) return `X ${display(first.x)}  Y ${display(first.y)}`;
  if (mark.mode !== 'measure-line' && mark.mode !== 'measure-edge') return undefined;
  const length = points.reduce((sum, point, index) => {
    const prior = points[index - 1];
    return prior ? sum + Math.hypot(point.x - prior.x, point.y - prior.y) : sum;
  }, 0);
  return display(length);
}

export function readPatternMarks(
  fixture: ShirtFixture,
  initial: readonly unknown[] | (() => readonly unknown[]) = [],
): readonly PatternMark[] {
  recoverContour(shirtWorkspaceIdentity(fixture));
  let stored: string | null;
  try {
    stored = wsLocal.getItem(patternMarksKey(fixture));
  } catch {
    return [];
  }
  // Missing source geometry must be reported to the person importing
  // the pattern. An existing list, even empty, bypasses grading entirely.
  if (stored === null && typeof initial === 'function') initial = initial();
  try {
    // An empty saved list is meaningful: the user removed all operations.
    const data: unknown = stored === null ? initial : JSON.parse(stored);
    if (!Array.isArray(data)) return [];
    return filterPatternMarks(fixture, data);
  } catch (reason) {
    if (reason instanceof UnsupportedDrawing) throw reason;
    return [];
  }
}

export function filterPatternMarks(fixture: ShirtFixture, raw: unknown[]): PatternMark[] {
  const data = raw as PatternMark[];
  const accepted = data.filter(
    (mark) =>
      !!mark &&
      typeof mark.id === 'string' &&
      fixture.pieces.some(({ pieceId }) => pieceId === mark.pieceId) &&
      [
        ...internalMarkModes,
        ...constructionMarkModes,
        'measure-point',
        'measure-line',
        'measure-edge',
        'callout',
        'pin',
        'topstitch-edge',
        'hardware',
        'lacing',
        'label',
      ].includes(mark.mode) &&
      Array.isArray(mark.points) &&
      mark.points.length <= maximumPatternMarkPoints &&
      mark.points.every(
        (point: ShirtPoint) => point && Number.isFinite(point.x) && Number.isFinite(point.y),
      ) &&
      (mark.hold === undefined ||
        (mark.mode === 'line' &&
          mark.guideline === true &&
          placementSchema.safeParse(mark.hold).success &&
          fixture.pieces.some((piece) => piece.pieceId === mark.pieceId))) &&
      (mark.skipFitting === undefined ||
        (mark.skipFitting === true &&
          mark.mode === 'line' &&
          mark.guideline === true &&
          !mark.points.length &&
          !mark.hold &&
          !mark.meshMm &&
          !mark.iron &&
          !mark.clothFold)) &&
      (mark.meshMm === undefined ||
        (mark.mode === 'line' &&
          mark.guideline === true &&
          cellMm.safeParse(mark.meshMm).success &&
          fixture.pieces.some((piece) => piece.pieceId === mark.pieceId))) &&
      (mark.iron === undefined ||
        (mark.mode === 'line' &&
          mark.guideline === true &&
          ironSchema.safeParse(mark.iron).success &&
          mark.iron.upper.pieceId === mark.pieceId &&
          fixture.pieces.some((piece) => piece.pieceId === mark.iron!.lower.pieceId))) &&
      (mark.clothFold === undefined ||
        ((mark.mode === 'line' || mark.mode === 'curve') &&
          clothFoldSchema.safeParse(mark.clothFold).success)) &&
      (mark.foldGuide === undefined ||
        (mark.mode === 'line' && typeof mark.foldGuide === 'boolean')) &&
      (mark.techCardFoldKey === undefined ||
        (typeof mark.techCardFoldKey === 'string' && mark.techCardFoldKey.trim().length > 0)) &&
      (mark.techCardFoldKind === undefined ||
        ['inward', 'outward', 'pleat', 'pleat_l', 'pleat_r'].includes(mark.techCardFoldKind)) &&
      (mark.foldAtSeam === undefined ||
        (!!mark.foldGuide &&
          !!mark.guideline &&
          !mark.clothFold &&
          !mark.iron &&
          mark.foldAtSeam?.toward === 'inside' &&
          typeof mark.foldAtSeam.seamId === 'string' &&
          mark.foldAtSeam.seamId.length > 0 &&
          ['a', 'b'].includes(mark.foldAtSeam.side))) &&
      (mark.text === undefined || typeof mark.text === 'string') &&
      (mark.guideline === undefined ||
        (mark.mode === 'line' && typeof mark.guideline === 'boolean')) &&
      (mark.beginsOnEdge === undefined ||
        (typeof mark.beginsOnEdge === 'boolean' &&
          (mark.mode === 'line' ||
            (mark.mode === 'drill' && mark.placementKind === 'landmark')))) &&
      (mark.notchDistance === undefined ||
        (mark.mode === 'notch' &&
          Array.isArray(mark.edges) &&
          mark.edges.length === 2 &&
          mark.edges.every((edge: unknown) => typeof edge === 'string') &&
          mark.edges[0] !== mark.edges[1] &&
          notchDistanceSchema.safeParse(mark.notchDistance).success)) &&
      (mark.pointBindings === undefined ||
        (canLinkPatternMark(mark) &&
          pointLineBindingsSchema.safeParse(mark.pointBindings).success &&
          mark.pointBindings.every(
            ({ index, direction }: PointLineBinding) =>
              index < mark.points.length && (!direction || canOrientLine(mark)),
          ))) &&
      (mark.mode !== 'hardware' || hardwareSchema.safeParse(mark.hardware).success) &&
      (mark.waistband === undefined || waistbandSchema.safeParse(mark.waistband).success) &&
      (mark.reinforcement === undefined ||
        reinforcementSchema.safeParse(mark.reinforcement).success) &&
      (mark.mode !== 'label' || garmentLabelSchema.safeParse(mark.garmentLabel).success) &&
      (mark.mode !== 'lacing' || lacingSchema.safeParse(mark.lacing).success) &&
      (mark.buttonRow === undefined || buttonRowSchema.safeParse(mark.buttonRow).success) &&
      (mark.placementKind === undefined ||
        (mark.mode === 'drill' &&
          ['drill', 'landmark', 'button', 'buttonhole'].includes(mark.placementKind))) &&
      (mark.placementSizeMm === undefined ||
        (Number.isFinite(mark.placementSizeMm) &&
          mark.placementSizeMm >= 1 &&
          mark.placementSizeMm <= 100)) &&
      (mark.drillDiameterMm === undefined ||
        (mark.mode === 'drill' && mark.drillDiameterMm > 0 && mark.drillDiameterMm <= 50)) &&
      (mark.pinScope === undefined ||
        (mark.mode === 'pin' && ['box', 'lasso', 'piece'].includes(mark.pinScope))) &&
      (mark.edgeFraction === undefined || (mark.edgeFraction >= 0 && mark.edgeFraction <= 1)) &&
      (mark.offsetMm === undefined || (mark.offsetMm >= 0.5 && mark.offsetMm <= 130)) &&
      [mark.tangentFractions, mark.incomingTangentFractions].every(
        (vectors) =>
          vectors === undefined ||
          (Array.isArray(vectors) &&
            vectors.length <= mark.points.length &&
            vectors.every(
              (p: ShirtPoint | null) =>
                p === null || (p && Number.isFinite(p.x) && Number.isFinite(p.y)),
            )),
      ) &&
      (mark.stitchFinish === undefined ||
        (!!mark.stitchMm && stitchFinishSchema.safeParse(mark.stitchFinish).success)) &&
      (mark.stitchMm === undefined ||
        ((mark.mode === 'topstitch-edge' || internalMarkModes.some((mode) => mode === mark.mode)) &&
          Number.isFinite(mark.stitchMm) &&
          mark.stitchMm >= 1 &&
          mark.stitchMm <= 10)),
  );
  if (
    accepted.length !== data.length &&
    data.some(
      (m) =>
        Array.isArray(m?.pointBindings) &&
        m.pointBindings.some(
          (b: PointLineBinding | null) =>
            b?.direction !== undefined || b?.reverseDirection !== undefined,
        ) &&
        fixture.pieces.some((p) => p.pieceId === m.pieceId) &&
        !accepted.includes(m),
    )
  )
    throw new UnsupportedDrawing(
      'Cannot open this internal line. Check its direction in the editor that saved it.',
    );
  if (data.some(hasConstructionLinks)) {
    try {
      if (data.some((m) => hasConstructionLinks(m) && !accepted.includes(m)))
        throw Error('Check the piece and its attached internal drawing.');
      validateMarkRelations(accepted);
    } catch (error) {
      throw new UnsupportedDrawing(
        error instanceof Error ? error.message : 'Check the internal drawing.',
      );
    }
  }
  return accepted;
}

class UnsupportedDrawing extends Error {}

export function applyShirtDrawnMarks(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
): ShirtFixture {
  if (marks.length || fixture.authoredPatternMarks?.length)
    fixture = { ...fixture, authoredPatternMarks: marks };
  if (fixture.pieceHolds || marks.some((m) => m.hold)) {
    const holds = new Map<string, PieceHold>();
    for (const { pieceId, hold } of marks)
      if (hold) holds.set(pieceId, { ...holds.get(pieceId), ...hold });
    fixture = { ...fixture, pieceHolds: holds.size ? Object.fromEntries(holds) : undefined };
  }
  if (fixture.meshByPiece?.size || marks.some((m) => m.meshMm !== undefined)) {
    const meshByPiece = new Map<string, number>();
    for (const mark of marks)
      if (mark.meshMm !== undefined) meshByPiece.set(mark.pieceId, mark.meshMm);
    fixture = { ...fixture, meshByPiece };
  }
  if (fixture.layerPresses?.length || marks.some((mark) => mark.iron)) {
    const pieces = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
    const layerPresses = marks.flatMap(({ id, iron }) => {
      if (!iron || !pieces.has(iron.upper.pieceId) || !pieces.has(iron.lower.pieceId)) return [];
      return [{ id, ...mapIron(iron, (key, p) => fromPieceFraction(pieces.get(key)!, p)) }];
    });
    fixture = { ...fixture, layerPresses };
  }
  const drawings = marks.filter(
    ({ mode, guideline }) =>
      !guideline &&
      (mode === 'topstitch-edge' ||
        mode === 'hardware' ||
        mode === 'lacing' ||
        mode === 'label' ||
        [...internalMarkModes, ...constructionMarkModes].some((drawing) => mode === drawing)),
  );
  const authoredPins = marks
    .filter(({ mode }) => mode === 'pin')
    .flatMap((mark) => {
      const points = markPath(fixture, mark);
      return points.length ? [{ pieceId: mark.pieceId, points, scope: mark.pinScope }] : [];
    });
  if (!drawings.length)
    return marks.length ? { ...fixture, authoredPins, authoredPatternMarks: marks } : fixture;
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const authoredTopstitches: NonNullable<ShirtFixture['authoredTopstitches']>[number][] = [];
  for (const mark of drawings) {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
    if (!piece) continue;
    const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
    const features = pieceFeatures.get(key);
    if (!features) continue;
    const pts = [...markPath(fixture, mark)];
    const [a, b] = pts;
    const author = { origin: 'operator' as const, ranges: [], confidence: 1 };
    if (mark.internalSource) {
      // Only address the source collection, before ordinary drawings were appended.
      const source = fixture.pieceFeatures.get(key)!;
      if (mark.mode === 'drill' && a) {
        const index = sourceKeys(source.drills).indexOf(mark.internalSource);
        if (index >= 0)
          pieceFeatures.set(key, {
            ...features,
            drills: features.drills.map((d, i) => (i === index ? { ...d, at: a } : d)),
          });
      } else if (a && b && internalMarkModes.some((m) => m === mark.mode)) {
        const index = sourceKeys(source.internal).indexOf(mark.internalSource);
        const closed = mark.mode !== 'line' && mark.mode !== 'curve';
        if (closed) pts.pop();
        if (index >= 0)
          pieceFeatures.set(key, {
            ...features,
            internal: features.internal.map((l, i) =>
              i === index ? { ...l, pts, closed, authoredQuadratic: undefined } : l,
            ),
          });
      }
      continue;
    }
    if (mark.garmentLabel && a) {
      const label = mark.garmentLabel;
      pieceFeatures.set(key, {
        ...features,
        internal:
          label.kind === 'Hang tag'
            ? features.internal
            : [
                ...features.internal,
                {
                  ...author,
                  kind: 'internal',
                  label: label.kind,
                  pts: labelCorners(label, a),
                  closed: true,
                },
              ],
        pointMarks:
          label.kind === 'Hang tag'
            ? [...(features.pointMarks ?? []), { kind: 'point-only', at: a }]
            : features.pointMarks,
        textMarks: [...(features.textMarks ?? []), { at: a, text: label.words || label.kind }],
      });
      continue;
    }
    if (mark.reinforcement) {
      try {
        const outline = reinforcementShape(fixture, mark.pieceId, mark.reinforcement, pts);
        pieceFeatures.set(key, {
          ...features,
          internal: [
            ...features.internal,
            {
              ...author,
              kind: 'internal',
              label: reinforcementLabel(mark.reinforcement),
              pts: outline,
              closed: true,
            },
          ],
        });
      } catch {
        /* Leave unresolved marks in the project for correction. */
      }
      continue;
    }
    if (mark.mode === 'hardware' && a && mark.hardware) {
      const item = mark.hardware;
      pieceFeatures.set(key, {
        ...features,
        internal: [
          ...features.internal,
          {
            ...author,
            kind: 'internal',
            label: item.kind,
            pts: hardwareFootprint(item, a),
            closed: true,
          },
        ],
        pointMarks: [...(features.pointMarks ?? []), { kind: 'point-only', at: a }],
        textMarks: [
          ...(features.textMarks ?? []),
          { at: a, text: item.kind + ' ' + item.sizeMm + ' mm' },
        ],
      });
      continue;
    }
    if (mark.mode === 'lacing' && mark.lacing) {
      const lacing = mark.lacing;
      try {
        const routes = lacingRoutes(fixture, lacing);
        for (const [index, target] of [lacing.a, lacing.b].entries()) {
          const panel = fixture.pieces.find(({ pieceId }) => pieceId === target.pieceId);
          if (!panel) continue;
          const featureKey = patternImportDxfPhaseECadTablePieceKeyV1(
            panel.pieceId,
            panel.pieceLineKey,
          );
          const data = pieceFeatures.get(featureKey);
          if (data)
            pieceFeatures.set(featureKey, {
              ...data,
              drills: [
                ...data.drills,
                ...routes[index]!.map((at) => ({
                  ...author,
                  kind: 'drill' as const,
                  form: 'circle' as const,
                  at,
                  sizeMm: lacing.diameterMm,
                })),
              ],
            });
        }
      } catch {
        /* A missing edge remains available to Check and can be removed. */
      }
      continue;
    }
    const linked = mark.pointBindings?.length ? { authoredMarkId: mark.id } : {};
    if (mark.mode === 'drill' && a && mark.placementKind && mark.placementKind !== 'drill') {
      pieceFeatures.set(key, {
        ...features,
        pointMarks: [...(features.pointMarks ?? []), { ...linked, kind: 'point-only', at: a }],
        textMarks: [
          ...(features.textMarks ?? []),
          {
            ...linked,
            at: a,
            text: markLabel(mark, pts) ?? 'Mark',
            ...(mark.placementKind === 'landmark' && !mark.text && mark.pointBindings?.length
              ? { generatedLandmarkLabel: true }
              : {}),
          },
        ],
      });
      continue;
    }
    if (mark.mode === 'drill' && a) {
      pieceFeatures.set(key, {
        ...features,
        drills: [
          ...features.drills,
          {
            ...author,
            ...linked,
            kind: 'drill',
            at: a,
            form: mark.drillDiameterMm ? 'circle' : 'point',
            sizeMm: mark.drillDiameterMm,
          },
        ],
      });
      continue;
    }
    if (!a || !b) continue;
    if (mark.mode === 'grainline') {
      pieceFeatures.set(key, {
        ...features,
        grainDirected: true,
        grain: {
          ...author,
          kind: 'grain',
          a,
          b,
          angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        },
      });
      continue;
    }
    if (mark.mode === 'cut-fold') {
      pieceFeatures.set(key, {
        ...features,
        fold: { ...author, kind: 'fold', a, b, label: 'Cut on fold' },
      });
      continue;
    }
    if (mark.mode === 'notch') {
      const notch = {
        ...author,
        kind: 'notch' as const,
        at: a,
        seg: [a, b] as [ShirtPoint, ShirtPoint],
        markId: mark.id,
        depthMm: Math.hypot(b.x - a.x, b.y - a.y),
      };
      const hasAllowance = mark.notchDistance
        ? notchAllowanceProfile(fixture, mark.pieceId)
        : fixture.allowanceProfiles?.has(mark.pieceId);
      const allowance = hasAllowance ? features.seamAllowance : undefined;
      const original = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      const resolved = allowance
        ? mark.notchDistance
          ? { ...notch, seamSourceAt: closestOnPolyline(a, allowance.sewing, true).q }
          : moveAllowanceNotch(notch, original, allowance.sewing, allowance.cut)
        : features.seamAllowance
          ? bindStitchNotch(notch, features.seamAllowance.sewing, features.seamAllowance.cut)
          : notch;
      pieceFeatures.set(key, { ...features, notches: [...features.notches, resolved] });
      continue;
    }
    const closed = mark.mode !== 'line' && mark.mode !== 'curve' && mark.mode !== 'topstitch-edge';
    if (mark.stitchMm)
      authoredTopstitches.push({
        id: mark.id,
        pieceId: mark.pieceId,
        points: [...pts],
        stitchMm: mark.stitchMm,
        finish: mark.stitchFinish,
      });
    if (closed) pts.pop();
    pieceFeatures.set(key, {
      ...features,
      internal: [
        ...features.internal,
        {
          kind: 'internal',
          origin: 'operator',
          confidence: 1,
          ranges: [],
          pts,
          closed,
          ...(canLinkPatternMark(mark) ? { authoredMarkId: mark.id } : {}),
          label: mark.stitchMm ? `Topstitch ${mark.stitchMm} mm` : mark.text?.trim() || undefined,
        },
      ],
    });
  }
  const stitchedSeams = new Set(
    marks.flatMap(({ stitchFinish }) => (stitchFinish?.seamId ? [stitchFinish.seamId] : [])),
  );
  const seams = stitchedSeams.size
    ? fixture.seams.map((seam) =>
        seam.finish || !stitchedSeams.has(seam.id)
          ? seam
          : { ...seam, finish: { kind: 'plain-to-one-side', allowances: 'keep' } as const },
      )
    : fixture.seams;
  return {
    ...fixture,
    seams,
    pieceFeatures,
    authoredTopstitches,
    authoredPins,
    authoredPatternMarks: marks,
  };
}
