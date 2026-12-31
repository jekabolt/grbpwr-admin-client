import { classifyMarks, type MarkDecision } from './native-marks';
import { finishesOnStations, freeHemEdges, projectHemmedAllowance } from './hem-allowance';
import { stationDisplacement, validOffsets, type Offset } from './contour-geometry';
import { anchorNotch, stitchStations } from './contour-stitch';
import { recoverContour } from './contour-storage';
import { wsLocal } from 'lib/workspace/storage';
import { fitGrainInside } from 'lib/pattern-import/semantics/grain-inside';
import { isPatternSlotKey, type PatternSlotKey } from './pattern-slots';
import { layerSettings } from './sheet-layers';
import { seamWalkRange, trimSeamSamples } from './seam-span';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { offsetContour } from 'lib/pattern-import/semantics/offset';
import {
  edgeFinishLabels,
  edgeFinishSchema,
  projectEdgeFinishes,
  type ShirtEdgeFinish,
} from './edge-finishing';
import {
  bindStitchNotch,
  allowanceProfileSchema,
  allowanceStations,
  moveAllowanceNotch,
  projectAllowance,
  type AllowanceProfile,
} from './seam-allowance';
import { EDGE_FINISH_STITCH_PREFIX } from './edge-treatment-geometry';
import { interfacingSchema, projectShirtInterfacing, type ShirtInterfacing } from './interfacing';
import { importedCurveDisplacement, type CurveControl } from './imported-outline-curves';
import { edgeLengthDisplacement, type EdgeLengthAdjustment } from './edge-length';
import { collarLayerPair } from './collar-layers';
import type { CadTablePieceFeatures } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtWorkspaceRef,
  type ShirtPoint,
  type ShirtSide,
} from './fixture';

export type ShirtPieceEdit = Readonly<{
  name: string;
  canvasLabel?: string;
  widthMm: number;
  heightMm: number;
  allowanceMm?: number;
  /** Construct the missing sewing boundary inside the existing cut, in mm. */
  stitchInsetMm?: number;
  allowanceProfile?: AllowanceProfile;
  cutQuantity?: number;
  grainAngleDeg?: number;
  importStamp?: string;
  nativeMarks?: readonly MarkDecision[];
  zeroAllowance?: true;
  fabricId?: string;
  patternSlot?: PatternSlotKey;
  layerOrder?: number;
  hiddenIn3d?: boolean;
  lockMovement?: boolean;
  edgeFinishes?: readonly ShirtEdgeFinish[];
  interfacing?: ShirtInterfacing;
  moves: readonly Readonly<{
    vertexId: string;
    endVertexId?: string;
    anchorStart?: boolean;
    curveControl?: CurveControl;
    edgeLength?: EdgeLengthAdjustment;
    exactVertex?: true;
    offsets?: readonly Offset[];
    allowanceOnly?: true;
    // Separate material stations. Older cut-based edits retain their original interpolation.
    stitch?: { offsets: readonly Offset[] };
    dx: number;
    dy: number;
    radius: number;
  }>[];
}>;
export type ShirtPieceEdits = Readonly<Record<string, ShirtPieceEdit>>;

type MapPoint = ((point: ShirtPoint) => ShirtPoint) & {
  sewing?: (p: ShirtPoint) => ShirtPoint;
  inset?: ShirtPoint[];
  drawing?: (p: ShirtPoint) => ShirtPoint;
};
const identityPoint: MapPoint = (point) => point;
type Piece = ShirtFixture['pieces'][number];

export function shirtPieceDimensions(piece: Piece) {
  const { minX, minY, maxX, maxY } = piece.cameraMm;
  return { widthMm: maxX - minX, heightMm: maxY - minY };
}

function length(a: ShirtPoint, b: ShirtPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function edgeFraction(point: ShirtPoint, start: ShirtPoint, end: ShirtPoint) {
  const x = end.x - start.x;
  const y = end.y - start.y;
  const squared = x * x + y * y;
  return squared
    ? Math.min(1, Math.max(0, ((point.x - start.x) * x + (point.y - start.y) * y) / squared))
    : 0;
}

function distanceFromEdge(point: ShirtPoint, start: ShirtPoint, end?: ShirtPoint) {
  if (!end) return length(start, point);
  const t = edgeFraction(point, start, end);
  return Math.hypot(
    point.x - start.x - t * (end.x - start.x),
    point.y - start.y - t * (end.y - start.y),
  );
}

export function mapShirtPiece(
  piece: Piece,
  edit: ShirtPieceEdit,
  stations?: ReturnType<typeof stitchStations>,
): MapPoint {
  const exact = new Map<number, readonly Offset[]>();
  const { widthMm, heightMm } = shirtPieceDimensions(piece);
  const sx = edit.widthMm / widthMm;
  const sy = edit.heightMm / heightMm;
  if (sx === 1 && sy === 1 && !edit.moves.length && !edit.stitchInsetMm) return identityPoint;
  const center = piece.sourceCenterMm;
  const scale: MapPoint =
    sx === 1 && sy === 1
      ? identityPoint
      : ({ x, y }) => ({
          x: center.x + sx * (x - center.x),
          y: center.y + sy * (y - center.y),
        });
  const vertices = new Map(
    piece.contours[0].vertices.map(({ vertexId, pointMm }) => [vertexId, pointMm]),
  );
  const steps: MapPoint[] = [scale];
  const allowanceSteps = new Set<number>();
  for (const {
    vertexId,
    endVertexId,
    anchorStart,
    curveControl,
    offsets,
    allowanceOnly,
    stitch,
    edgeLength,
    dx,
    dy,
    radius,
  } of edit.moves) {
    const source = vertices.get(vertexId);
    if (!source) throw new Error('The contour point is no longer available.');
    const currentPoint = (value: ShirtPoint) => steps.reduce((point, step) => step(point), value);
    if (offsets) {
      const boundary = piece.contours[0].vertices.map(({ vertexId, pointMm }) => ({
        vertexId,
        pointMm: currentPoint(pointMm),
      }));
      if (stitch) exact.set(steps.length, stitch.offsets);
      if (allowanceOnly) allowanceSteps.add(steps.length);
      steps.push(stationDisplacement(boundary, offsets, radius));
      continue;
    }
    if (curveControl && endVertexId) {
      steps.push(
        importedCurveDisplacement(
          piece,
          vertexId,
          endVertexId,
          curveControl,
          { x: dx, y: dy },
          radius,
          currentPoint,
        ),
      );
      continue;
    }
    if (edgeLength && endVertexId) {
      const boundary = piece.contours[0].vertices.map(({ vertexId, pointMm }) => ({
        vertexId,
        pointMm: currentPoint(pointMm),
      }));
      steps.push(edgeLengthDisplacement(boundary, vertexId, endVertexId, edgeLength, radius));
      continue;
    }
    const anchor = currentPoint(source);
    const destination = endVertexId ? vertices.get(endVertexId) : undefined;
    if (endVertexId && !destination) throw new Error('The contour edge is no longer available.');
    const end = destination && currentPoint(destination);
    steps.push((point) => {
      const t = Math.max(0, 1 - distanceFromEdge(point, anchor, end) / radius);
      const weight =
        t * t * (3 - 2 * t) * (anchorStart && end ? edgeFraction(point, anchor, end) : 1);
      return { x: point.x + weight * dx, y: point.y + weight * dy };
    });
  }
  const map: MapPoint = (point) => steps.reduce((current, step) => step(current), point);
  if (allowanceSteps.size) {
    // A wider cut moves edge notches, but must not drag a nearby drill,
    // fold or pocket with the falloff used for a shape correction.
    const shape = steps.filter((_, i) => !allowanceSteps.has(i));
    map.drawing = (point) => shape.reduce((current, step) => step(current), point);
  }
  // Construct sewing after any cut-only edits already on the piece. From
  // the first dual-contour gesture on, replay its exact stations just like
  // a DXF sewing boundary. Regenerating after that gesture loses the edit.
  let first = 0;
  if (edit.stitchInsetMm) {
    first = exact.keys().next().value ?? steps.length;
    const prefix = steps.slice(0, first);
    const cut = [...vertices.values()].map((p) => prefix.reduce((v, step) => step(v), p));
    const offset = offsetContour(cut, -edit.stitchInsetMm);
    if (!offset.report.ok || !ringStrictlyInside(offset.pts, cut))
      throw Error('The stitch line would collapse or cross the cut. Try a smaller allowance.');
    stations = allowanceStations(undefined, [], offset.pts);
  }
  if (stations && (exact.size || edit.stitchInsetMm)) {
    const points = stations.map((s) => s.pointMm);
    const indices = new Map(stations.map((s, i) => [s.vertexId, i]));
    for (const [index, step] of steps.entries()) {
      if (index < first || (edit.stitchInsetMm && allowanceSteps.has(index))) continue;
      const offsets = exact.get(index);
      if (!offsets) {
        for (let i = 0; i < points.length; i++) points[i] = step(points[i]!);
        continue;
      }
      for (const { vertexId, dx, dy } of offsets) {
        const i = indices.get(vertexId);
        if (i === undefined) throw new Error('An edited stitch point is missing.');
        const p = points[i]!;
        points[i] = { x: p.x + dx, y: p.y + dy };
      }
    }
    const key = (p: ShirtPoint) => p.x + ',' + p.y;
    const byPosition = new Map(stations.map((s, i) => [key(s.pointMm), points[i]!]));
    map.sewing = (p) => byPosition.get(key(p)) ?? map(p);
    if (edit.stitchInsetMm) map.inset = points;
  }
  return map;
}

export function isShirtPieceEdit(value: unknown): value is ShirtPieceEdit {
  if (!value || typeof value !== 'object') return false;
  const edit = value as ShirtPieceEdit;
  return (
    (edit.zeroAllowance === undefined || edit.zeroAllowance===true) &&
    (edit.stitchInsetMm === undefined ||
      (Number.isFinite(edit.stitchInsetMm) && edit.stitchInsetMm >= 0.1 &&
       edit.stitchInsetMm <= 100 && !edit.zeroAllowance)) &&
    (edit.nativeMarks===undefined || (Array.isArray(edit.nativeMarks) &&
     edit.nativeMarks.every(v=>v && typeof v.key==='string' && /^[a-f0-9]{64}$/.test(v.key) && (v.action==='edge'||v.action==='internal') &&
     (v.at===undefined || (v.action==='edge' && v.at!=null && Number.isFinite(v.at.x) && Number.isFinite(v.at.y)))) &&
     new Set(edit.nativeMarks.map(v=>v.key)).size===edit.nativeMarks.length)) &&
    (edit.importStamp === undefined ||
      (typeof edit.importStamp === 'string' && /^[a-f0-9]{64}$/.test(edit.importStamp))) &&
    typeof edit.name === 'string' &&
    edit.name.trim().length > 0 &&
    edit.name.length <= 80 &&
    (edit.canvasLabel === undefined ||
      (typeof edit.canvasLabel === 'string' &&
        edit.canvasLabel.trim().length > 0 &&
        edit.canvasLabel.length <= 80)) &&
    [edit.widthMm, edit.heightMm].every((n) => Number.isFinite(n) && n >= 1 && n <= 2000) &&
    (edit.fabricId === undefined ||
      (typeof edit.fabricId === 'string' && edit.fabricId.length > 0)) &&
    (edit.patternSlot === undefined || isPatternSlotKey(edit.patternSlot)) &&
    (edit.layerOrder === undefined || Number.isSafeInteger(edit.layerOrder)) &&
    (edit.hiddenIn3d === undefined || typeof edit.hiddenIn3d === 'boolean') &&
    (edit.lockMovement === undefined || typeof edit.lockMovement === 'boolean') &&
    (edit.grainAngleDeg === undefined ||
      (Number.isFinite(edit.grainAngleDeg) &&
        edit.grainAngleDeg >= 0 &&
        edit.grainAngleDeg < 360)) &&
    (edit.cutQuantity === undefined ||
      (Number.isInteger(edit.cutQuantity) && edit.cutQuantity >= 1 && edit.cutQuantity <= 99)) &&
    (edit.allowanceMm === undefined ||
      (Number.isFinite(edit.allowanceMm) && edit.allowanceMm >= 0 && edit.allowanceMm <= 100)) &&
    (edit.allowanceProfile === undefined ||
      allowanceProfileSchema.safeParse(edit.allowanceProfile).success) &&
    (edit.edgeFinishes === undefined ||
      (Array.isArray(edit.edgeFinishes) &&
        edit.edgeFinishes.every((value) => edgeFinishSchema.safeParse(value).success))) &&
    (edit.interfacing === undefined || interfacingSchema.safeParse(edit.interfacing).success) &&
    Array.isArray(edit.moves) &&
    edit.moves.every(
      (move) =>
        move &&
        typeof move.vertexId === 'string' &&
        (move.allowanceOnly === undefined ||
          (move.allowanceOnly === true && move.stitch?.offsets?.length === 0)) &&
        (move.stitch === undefined ||
          (move.offsets !== undefined &&
            !!move.stitch &&
            Array.isArray(move.stitch.offsets) &&
            (!move.stitch.offsets.length || validOffsets(move.stitch.offsets)))) &&
        (move.offsets === undefined ||
          (validOffsets(move.offsets) &&
            !move.endVertexId &&
            !move.curveControl &&
            !move.edgeLength &&
            !move.anchorStart &&
            !move.exactVertex &&
            move.dx === 0 &&
            move.dy === 0 &&
            move.radius === 34 &&
            move.offsets.some(({ vertexId }: Offset) => vertexId === move.vertexId))) &&
        (move.endVertexId === undefined || typeof move.endVertexId === 'string') &&
        (move.anchorStart === undefined ||
          (typeof move.anchorStart === 'boolean' && !!move.endVertexId)) &&
        (move.curveControl === undefined ||
          ((move.curveControl === 'startControl' || move.curveControl === 'endControl') &&
            !!move.endVertexId &&
            move.endVertexId !== move.vertexId &&
            move.anchorStart === undefined)) &&
        (move.edgeLength === undefined ||
          (!!move.edgeLength &&
            !!move.endVertexId &&
            move.endVertexId !== move.vertexId &&
            move.dx === 0 &&
            move.dy === 0 &&
            move.anchorStart === undefined &&
            move.curveControl === undefined &&
            Number.isFinite(move.edgeLength.scale) &&
            move.edgeLength.scale > 0 &&
            ['start', 'end', 'center'].includes(move.edgeLength.anchor) &&
            (move.edgeLength.lockNeighbors === undefined ||
              move.edgeLength.lockNeighbors === true))) &&
        (move.exactVertex === undefined ||
          (move.exactVertex === true &&
            !move.endVertexId &&
            !move.curveControl &&
            !move.edgeLength)) &&
        [move.dx, move.dy, move.radius].every(Number.isFinite) &&
        move.radius > 0 &&
        move.radius <= 2000 &&
        (move.exactVertex
          ? Math.hypot(move.dx, move.dy) <= 2000
          : Math.hypot(move.dx, move.dy) * 2 <= move.radius * (1 + 4 * Number.EPSILON)),
    )
  );
}

// Archives saved before the initial levels were editable have no layer
// table. Restore levels only for that generation and preserve any edits.
export function restoredPieceOrders(
  fixture: ShirtFixture,
  edits: ShirtPieceEdits,
): ShirtPieceEdits {
  const layers = fixture.panelLayout?.layers;
  if (!layers) return edits;
  const restored = { ...edits };
  for (const piece of fixture.pieces) {
    const id = piece.pieceId;
    const level = layers[id];
    if (typeof level !== 'number' || edits[id]?.layerOrder !== undefined) continue;
    const base = edits[id] ?? {
      name: fixture.pieceDisplayNames.get(id) ?? fixture.panelLayout?.labels?.[id] ?? id,
      canvasLabel:
        fixture.pieceFeatures.get(patternImportDxfPhaseECadTablePieceKeyV1(id, piece.pieceLineKey))
          ?.pieceLabel ?? undefined,
      ...shirtPieceDimensions(piece),
      moves: [],
    };
    restored[id] = { ...base, layerOrder: level };
  }
  return restored;
}

export function readShirtPieceEdits(fixture: ShirtFixture): ShirtPieceEdits {
  recoverContour(shirtWorkspaceIdentity(fixture));
  const initial: Record<string, ShirtPieceEdit> = { ...restoredPieceOrders(fixture, {}) };
  const imported = fixture.sheetLayers?.interfacing;
  if (imported?.size)
    for (const piece of fixture.pieces) {
      const interfacing = imported.get(piece.pieceId);
      if (interfacing)
        initial[piece.pieceId] = {
          name: fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.pieceId,
          ...shirtPieceDimensions(piece),
          moves: [],
          layerOrder: initial[piece.pieceId]?.layerOrder,
          interfacing,
        };
    }
  try {
    const raw: unknown = JSON.parse(wsLocal.getItem(shirtPieceStorageKey(fixture)) ?? '{}');
    if (!raw || typeof raw !== 'object') return initial;
    return {
      ...initial,
      ...Object.fromEntries(
        fixture.pieces.flatMap((piece) => {
          const edit = (raw as Record<string, unknown>)[piece.pieceId];
          const ids = new Set(piece.contours[0].vertices.map(({ vertexId }) => vertexId));
          if (!isShirtPieceEdit(edit)) return [];
          let stations = stitchStations(fixture, piece);
          if (edit.stitchInsetMm && edit.moves.some((m) => m.stitch)) {
            try {
              stations = allowanceStations(undefined, [], mapShirtPiece(piece, edit).inset);
            } catch {
              return [];
            }
          }
          const stitchIds = new Set(stations?.map((v) => v.vertexId));
          return edit.moves.every(
              ({ vertexId, endVertexId, offsets, stitch }) =>
                (!stitch ||
                  (stitchIds.size > 0 && stitch.offsets.every((o) => stitchIds.has(o.vertexId)))) &&
                ids.has(vertexId) &&
                (!endVertexId || ids.has(endVertexId)) &&
                (!offsets || offsets.every((o) => ids.has(o.vertexId))),
            )
            ? [[piece.pieceId, edit]]
            : [];
        }),
      ),
    };
  } catch {
    return initial;
  }
}

export const shirtPieceStorageKey = (fixture: ShirtWorkspaceRef) =>
  `lekalo:shirt-pieces:1:${shirtWorkspaceIdentity(fixture)}`;

function mapContour<
  C extends ShirtFixture['tableProjection']['pieces'][number]['contours'][number],
>(contour: C, map: MapPoint): C {
  const points = contour.vertices.map(({ pointMm }) => map(pointMm));
  let mm = 0;
  const arcs = points.map((point, index) => {
    if (index > 0) mm += length(points[index - 1]!, point);
    return mm;
  });
  if (contour.closed) mm += length(points.at(-1)!, points[0]!);
  if (!(mm > 0)) throw new Error('The edited contour must have a positive length.');
  return {
    ...contour,
    vertices: contour.vertices.map((vertex, index) => ({
      ...vertex,
      pointMm: points[index]!,
      normalizedArc: arcs[index]! / mm,
    })),
  };
}

export function mapShirtPieceFeatures(
  features: CadTablePieceFeatures,
  name: string,
  map: MapPoint,
  mapInternalPoint?: (point: ShirtPoint, anchor: ShirtPoint) => ShirtPoint,
): CadTablePieceFeatures {
  const drawing = map.drawing ?? map;
  const axes = <T extends { a: ShirtPoint; b: ShirtPoint }>(line: T): T => ({
    ...line,
    a: drawing(line.a),
    b: drawing(line.b),
  });
  const grain = features.grain && axes(features.grain);
  if (grain)
    grain.angleDeg = (Math.atan2(grain.b.y - grain.a.y, grain.b.x - grain.a.x) * 180) / Math.PI;
  return {
    ...features,
    pieceLabel: name,
    grain,
    fold: features.fold && axes(features.fold),
    internal: features.internal.map((mark) => {
      const anchor = mark.pts[0] ?? mark.authoredQuadratic?.[0];
      const move =
        mapInternalPoint && anchor
          ? (point: ShirtPoint) => mapInternalPoint(point, anchor)
          : drawing;
      return {
        ...mark,
        pts: mark.pts.map(move),
        authoredQuadratic: mark.authoredQuadratic && [
          move(mark.authoredQuadratic[0]),
          move(mark.authoredQuadratic[1]),
          move(mark.authoredQuadratic[2]),
        ],
        authoredTurnAllowance: mark.authoredTurnAllowance && {
          ...mark.authoredTurnAllowance,
          cut: [move(mark.authoredTurnAllowance.cut[0]), move(mark.authoredTurnAllowance.cut[1])],
          sewing: [
            move(mark.authoredTurnAllowance.sewing[0]),
            move(mark.authoredTurnAllowance.sewing[1]),
          ],
        },
      };
    }),
    notches: features.notches.map((notch) => {
      if (map.sewing && features.seamAllowance)
        return anchorNotch(
          notch,
          features.seamAllowance.cut,
          features.seamAllowance.sewing,
          map,
          map.sewing,
        );
      const [a, b] = [map(notch.seg[0]), map(notch.seg[1])];
      return {
        ...notch,
        at: map(notch.at),
        seamSourceAt: notch.seamSourceAt && map(notch.seamSourceAt),
        seg: [a, b],
        depthMm: length(a, b),
      };
    }),
    drills: features.drills.map((mark) => ({ ...mark, at: drawing(mark.at) })),
    pointMarks: features.pointMarks?.map((mark) => ({ ...mark, at: drawing(mark.at) })),
    textMarks: features.textMarks?.map((mark) => ({ ...mark, at: drawing(mark.at) })),
    seamAllowance: features.seamAllowance && {
      ...features.seamAllowance,
      cut: features.seamAllowance.cut.map(map),
      sewing: features.seamAllowance.sewing.map(map.sewing ?? map),
    },
  };
}

export function grainAtAngle(
  grain: CadTablePieceFeatures['grain'],
  outline: readonly ShirtPoint[],
  angleDeg: number,
): CadTablePieceFeatures['grain'] {
  const xs = outline.map(({ x }) => x),
    ys = outline.map(({ y }) => y);
  const x = grain ? (grain.a.x + grain.b.x) / 2 : (Math.max(...xs) + Math.min(...xs)) / 2;
  const y = grain ? (grain.a.y + grain.b.y) / 2 : (Math.max(...ys) + Math.min(...ys)) / 2;
  const radius = grain
    ? Math.hypot(grain.b.x - grain.a.x, grain.b.y - grain.a.y) / 2
    : Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.3;
  const angle = (angleDeg * Math.PI) / 180;
  const dx = radius * Math.cos(angle),
    dy = radius * Math.sin(angle);
  const fitted = fitGrainInside({ x: x - dx, y: y - dy }, { x: x + dx, y: y + dy }, [outline], {
    minMm: 1,
    tol: 0.05,
  });
  return fitted
    ? {
        kind: 'grain',
        origin: grain?.origin ?? 'operator',
        confidence: grain?.confidence ?? 1,
        ranges: grain?.ranges ?? [],
        a: fitted[0],
        b: fitted[1],
        angleDeg,
      }
    : null;
}

/** The two collar layers are one shape cut twice: a reshape of either moves both, outline and inner
 * lines alike (the facing's own edit after the shell's), so their roll guides stay one curve. */
function linkCollarLayers(
  fixture: ShirtFixture,
  maps: Map<string, MapPoint>,
  edits: Record<string, ShirtPieceEdit>,
) {
  const pair = collarLayerPair(fixture);
  if (!pair) return;
  const { shellId, facingId, offset } = pair;
  const shell = maps.get(shellId) ?? identityPoint;
  const facing = maps.get(facingId) ?? identityPoint;
  if (shell === identityPoint && facing === identityPoint) return;
  const toFacing: MapPoint = ({ x, y }) => ({ x: x + offset.x, y: y + offset.y });
  const toShell: MapPoint = ({ x, y }) => ({ x: x - offset.x, y: y - offset.y });
  const both: MapPoint = (point) => toShell(facing(toFacing(shell(point))));
  const other: MapPoint = (point) => toFacing(both(toShell(point)));
  if (shell.sewing || facing.sewing) {
    both.sewing = (p) => toShell((facing.sewing ?? facing)(toFacing((shell.sewing ?? shell)(p))));
    other.sewing = (p) => toFacing(both.sewing!(toShell(p)));
  }
  maps.set(shellId, both);
  maps.set(facingId, other);
  for (const piece of fixture.pieces) {
    if (piece.pieceId !== shellId && piece.pieceId !== facingId) continue;
    edits[piece.pieceId] ??= {
      name: fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.pieceId,
      ...shirtPieceDimensions(piece),
      moves: [],
    };
  }
}

export function applyShirtPieceEdits(fixture: ShirtFixture, edits: ShirtPieceEdits): ShirtFixture {
  const resolved = { ...edits };
  for (const { pieceId, sourceId } of fixture.authoredLayers ?? []) {
    const root = edits[sourceId];
    if (!root) continue;
    const layer = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    const source = fixture.pieces.find((piece) => piece.pieceId === sourceId)!;
    const layerVertices = layer.contours[0].vertices;
    const layerSeam = stitchStations(fixture, layer),
      sourceSeam = stitchStations(fixture, source);
    const sourceIndices = new Map(
      source.contours[0].vertices.map(({ vertexId }, index) => [vertexId, index]),
    );
    resolved[pieceId] = {
      ...edits[pieceId],
      name: edits[pieceId]?.name ?? fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
      widthMm: root.widthMm,
      heightMm: root.heightMm,
      moves: root.moves.flatMap((move) => {
        const i = sourceIndices.get(move.vertexId);
        const j = move.endVertexId ? sourceIndices.get(move.endVertexId) : undefined;
        const start = i === undefined ? undefined : layerVertices[i]?.vertexId;
        const end = j === undefined ? undefined : layerVertices[j]?.vertexId;
        return start && (!move.endVertexId || end)
          ? [
              {
                ...move,
                vertexId: start,
                endVertexId: end,
                stitch:
                  move.stitch && layerSeam
                    ? {
                        offsets: move.stitch.offsets.map((o) => {
                          const i = sourceSeam?.findIndex((s) => s.vertexId === o.vertexId);
                          if (
                            i === undefined ||
                            !layerSeam[i] ||
                            layerSeam.length !== sourceSeam?.length
                          )
                            throw new Error('The layer no longer matches the stitch contour.');
                          return { ...o, vertexId: layerSeam[i]!.vertexId };
                        }),
                      }
                    : undefined,
                offsets: move.offsets?.map((o) => {
                  const index = sourceIndices.get(o.vertexId);
                  const vertexId = index === undefined ? undefined : layerVertices[index]?.vertexId;
                  if (!vertexId) throw new Error('The layer no longer matches the edited outline.');
                  return { ...o, vertexId };
                }),
              },
            ]
          : [];
      }),
    };
  }
  edits = resolved;
  const maps = new Map<string, MapPoint>();
  for (const piece of fixture.pieces) {
    const edit = edits[piece.pieceId];
    if (!edit) continue;
    if (!isShirtPieceEdit(edit)) throw new Error('Enter a name and dimensions from 1 to 2000 mm.');
    const dual = edit.moves.some((m) => m.stitch);
    const stations = dual ? stitchStations(fixture, piece) : undefined;
    if (dual && !stations && !edit.stitchInsetMm) throw new Error('The edited stitch contour is missing.');
    maps.set(piece.pieceId, mapShirtPiece(piece, edit, stations));
  }
  linkCollarLayers(fixture, maps, resolved);
  if (!maps.size) return fixture;
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const pieceDisplayNames = new Map(fixture.pieceDisplayNames);
  const patternSlots = new Map(fixture.patternSlots);
  const confirmedZero = new Set(fixture.confirmedZero);
  const stitchInsets = new Map(fixture.stitchInsets);
  const authoredAllowances = new Map(fixture.authoredAllowances);
  const allowanceProfiles = new Map(fixture.allowanceProfiles);
  const authoredFinishes = new Map(fixture.authoredFinishes);
  const authoredHems = new Map(fixture.authoredHems);
  const authoredHemShells = new Map(fixture.authoredHemShells);
  const authoredEdgeStitches = new Map(fixture.authoredEdgeStitches);
  const authoredInterfacings = new Map(fixture.authoredInterfacings);
  const keepFinish = (
    pieceId: string,
    finishes: readonly ShirtEdgeFinish[],
    { hems, hemShell, strokes }: ReturnType<typeof projectEdgeFinishes>,
    shell?: readonly ShirtPoint[],
  ) => {
    authoredFinishes.set(pieceId, finishes);
    if (hems.length) authoredHems.set(pieceId, hems);
    const outline = hemShell ?? (hems.length ? shell : undefined);
    if (outline) authoredHemShells.set(pieceId, outline);
    if (strokes.length) authoredEdgeStitches.set(pieceId, strokes);
  };
  const pieces = fixture.pieces.map((piece) => {
    const map = maps.get(piece.pieceId);
    if (!map) return piece;
    const reshaped = map !== identityPoint;
    const contours = reshaped
      ? piece.contours.map((contour) => mapContour(contour, map))
      : piece.contours;
    const vertices = contours[0]!.vertices;
    const xs = vertices.map(({ pointMm }) => pointMm.x);
    const ys = vertices.map(({ pointMm }) => pointMm.y);
    const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
    const raw = pieceFeatures.get(key);
    const edit = edits[piece.pieceId]!;
    const sourceSeam=fixture.tableProjection.pieces.find(p=>p.pieceId===piece.pieceId)?.contours.find(c=>c.role==='sewing-boundary');
    if (edit.stitchInsetMm) {
      if (!raw || sourceSeam || raw.seamAllowance || fixture.stitchOnly?.has(piece.pieceId) || !map.inset)
        throw Error('Keep the original stitch line. Change the cut instead.');
      const cut = vertices.map((v) => v.pointMm);
      if (!ringStrictlyInside(map.inset, cut) ||
          fixture.tableProjection.pieces.find((p) => p.pieceId === piece.pieceId)?.contours.some(
            (c) => c.role === 'hole' && !ringStrictlyInside(c.vertices.map((v) => map(v.pointMm)), map.inset!)))
        throw Error('Keep the stitch line inside the cut and clear of all cut-outs.');
      stitchInsets.set(piece.pieceId, edit.stitchInsetMm);
    }
    if (edit.zeroAllowance && !edit.allowanceMm && !edit.allowanceProfile && !edit.edgeFinishes?.length &&
        ((!sourceSeam && !raw?.seamAllowance) || fixture.stitchOnly?.has(piece.pieceId)))
      confirmedZero.add(piece.pieceId);
    const features=raw && edit.nativeMarks?.length ? classifyMarks(raw,edit.nativeMarks,
       piece.contours[0].vertices.map(v=>v.pointMm),sourceSeam?.vertices.map(v=>v.pointMm)??null) :raw;
    pieceDisplayNames.set(piece.pieceId, edit.name);
    if (edit.patternSlot) patternSlots.set(piece.pieceId, edit.patternSlot);
    if (features) {
      const originalName = fixture.pieceDisplayNames.get(piece.pieceId) ?? features.pieceLabel;
      const label =
        edit.canvasLabel ??
        (edit.name === originalName ? features.pieceLabel ?? edit.name : edit.name);
      const transformed = reshaped
        ? mapShirtPieceFeatures(features, label, map)
        : { ...features, pieceLabel: label };
      const grain =
        edit.grainAngleDeg === undefined
          ? transformed.grain
          : grainAtAngle(
              transformed.grain,
              vertices.map(({ pointMm }) => pointMm),
              edit.grainAngleDeg,
            );
      const mapped = { ...transformed, grain, quantity: edit.cutQuantity ?? features.quantity };
      if (map.inset) {
        mapped.seamAllowance = {
          cut: vertices.map((v) => v.pointMm),
          sewing: map.inset,
          cutPathId: 1,
          sewingPathId: 14,
        };
      }
      if (edit.allowanceProfile) {
        const tablePiece = fixture.tableProjection.pieces.find(
          ({ pieceId }) => pieceId === piece.pieceId,
        );
        const stations = allowanceStations(
          tablePiece,
          vertices,
          mapped.seamAllowance?.sewing,
          map.sewing ?? map,
        );
        const finished = edit.edgeFinishes?.length
          ? projectHemmedAllowance(
              stations,
              edit.allowanceProfile,
              finishesOnStations(vertices, stations, edit.edgeFinishes),
              mapped.fold ?? undefined,
            )
          : undefined;
        const { cut, sewing } =
          finished ?? projectAllowance(stations, edit.allowanceProfile, mapped.fold ?? undefined);
        const oldCut = mapped.seamAllowance?.cut ?? vertices.map(({ pointMm }) => pointMm);
        if (
          tablePiece?.contours.some(
            ({ role, vertices }) =>
              role === 'hole' &&
              !ringStrictlyInside(
                vertices.map(({ pointMm }) => map(pointMm)),
                cut,
              ),
          )
        )
          throw new Error('The cutting outline must contain all cut-outs.');
        pieceFeatures.set(key, {
          ...mapped,
          notches: mapped.notches.map((notch) => moveAllowanceNotch(notch, oldCut, sewing, cut)),
          internal: finished ? [...mapped.internal, ...finishFeatures(finished)] : mapped.internal,
          seamAllowance: { cut, sewing, cutPathId: 1, sewingPathId: 14 },
        });
        allowanceProfiles.set(piece.pieceId, edit.allowanceProfile);
        // The fitted cloth ends on the stitch line wherever a turned hem carries on from it.
        if (finished)
          keepFinish(
            piece.pieceId,
            edit.edgeFinishes!,
            finished,
            sewing.length === vertices.length &&
              sewing.every(
                (point, i) =>
                  Math.hypot(point.x - vertices[i]!.pointMm.x, point.y - vertices[i]!.pointMm.y) <
                  1e-6,
              )
              ? undefined
              : sewing,
          );
      } else if (edit.edgeFinishes?.length) {
        const finished = projectEdgeFinishes(
          vertices,
          edit.allowanceMm ?? 0,
          edit.edgeFinishes,
          mapped.seamAllowance?.sewing,
        );
        pieceFeatures.set(key, {
          ...mapped,
          notches: mapped.notches.map((n) =>
            bindStitchNotch(n, mapped.seamAllowance?.sewing ?? finished.sewing, finished.cut),
          ),
          internal: [...mapped.internal, ...finishFeatures(finished)],
          seamAllowance: {
            cut: finished.cut,
            sewing: mapped.seamAllowance?.sewing ?? finished.sewing,
            cutPathId: 1,
            sewingPathId: 14,
          },
        });
        keepFinish(piece.pieceId, edit.edgeFinishes, finished);
      } else if (edit.allowanceMm) {
        const importedSewing = fixture.tableProjection.pieces
          .find(({ pieceId }) => pieceId === piece.pieceId)
          ?.contours.find(({ role, closed }) => role === 'sewing-boundary' && closed);
        const sewing =
          mapped.seamAllowance?.sewing ??
          (importedSewing && importedSewing.vertices.length >= 3
            ? importedSewing.vertices.map(({ pointMm }) => (map.sewing ?? map)(pointMm))
            : vertices.map(({ pointMm }) => pointMm));
        const offset = offsetContour(sewing, edit.allowanceMm);
        if (!offset.report.ok || !ringStrictlyInside(sewing, offset.pts))
          throw new Error('The allowance must form one cut outline around the sewing line.');
        const previousCut = mapped.seamAllowance?.cut ?? vertices.map((v) => v.pointMm);
        pieceFeatures.set(key, {
          ...mapped,
          notches: mapped.notches.map((notch) =>
            moveAllowanceNotch(notch, previousCut, sewing, offset.pts),
          ),
          seamAllowance: { cut: offset.pts, sewing, cutPathId: 1, sewingPathId: 14 },
        });
      } else {
        pieceFeatures.set(key, mapped);
      }
    }
    if (edit.allowanceProfile)
      authoredAllowances.set(piece.pieceId, edit.allowanceProfile.defaultMm);
    else if (edit.allowanceMm) authoredAllowances.set(piece.pieceId, edit.allowanceMm);
    if (edit.interfacing) {
      const current = pieceFeatures.get(key);
      const outline = current?.seamAllowance?.cut ?? vertices.map(({ pointMm }) => pointMm);
      const pattern = fixture.tableProjection.pieces.find(
        ({ pieceId }) => pieceId === piece.pieceId,
      );
      authoredInterfacings.set(
        piece.pieceId,
        projectShirtInterfacing(edit.interfacing, outline, current?.quantity ?? 1, {
          importedShape:
            !reshaped && edit.allowanceMm === undefined && !edit.allowanceProfile
              ? fixture.sheetLayers?.interfacing?.get(piece.pieceId)?.shape
              : undefined,
          sewing:
            current?.seamAllowance?.sewing ??
            pattern?.contours
              .find(({ role, closed }) => role === 'sewing-boundary' && closed)
              ?.vertices.map(({ pointMm }) => map(pointMm)),
          holes: pattern?.contours
            .filter(({ role }) => role === 'hole')
            .map(({ vertices }) => vertices.map(({ pointMm }) => map(pointMm))),
          grain: current?.grain,
          internals: current?.internal.map((line) => ({
            layer: line.label || 'Internal',
            closed: line.closed,
            points: [...line.pts],
          })),
          allowanceMm: edit.allowanceMm,
        }),
      );
    }
    const total = reshaped
      ? vertices.reduce(
          (sum, { pointMm }, index) =>
            sum + length(pointMm, vertices[(index + 1) % vertices.length]!.pointMm),
          0,
        )
      : piece.total;
    return {
      ...piece,
      contours,
      total,
      grainDegrees: pieceFeatures.get(key)?.grain?.angleDeg ?? piece.grainDegrees,
      cameraMm: reshaped
        ? {
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minY: Math.min(...ys),
            maxY: Math.max(...ys),
            padding: piece.cameraMm.padding,
          }
        : piece.cameraMm,
    };
  });
  const byId = new Map(pieces.map((piece) => [piece.pieceId, piece]));
  const mapSide = (side: ShirtSide): ShirtSide => {
    const map = maps.get(side.pieceId);
    if (!map || map === identityPoint) return side;
    const piece = byId.get(side.pieceId)!;
    const vertices = new Map(
      piece.contours[0]!.vertices.map((vertex) => [vertex.vertexId, vertex]),
    );
    const ordered = side.vertexIds.map((id) => vertices.get(id)!);
    const [start, end] = seamWalkRange(
      piece.contours[0].vertices,
      ordered[0]!.ordinal,
      ordered.length - 1,
      side.trim,
    );
    return {
      ...side,
      range: [start, end],
      lengthMm: (end - start) * piece.total,
      samples: trimSeamSamples(
        ordered.map(({ pointMm }) => pointMm),
        side.trim,
      ),
      fitSewingSamples: side.fitSewingSamples?.map(map.drawing ?? map),
    };
  };
  return {
    ...fixture,
    pieces,
    projection: { ...fixture.projection, pieces },
    pieceFeatures,
    pieceDisplayNames,
    patternSlots,
    ...layerSettings(pieces, patternSlots, fixture.sheetLayers, edits),
    authoredAllowances,
    stitchInsets,
    confirmedZero,
    allowanceProfiles,
    authoredFinishes,
    authoredHems,
    authoredHemShells,
    authoredEdgeStitches,
    authoredInterfacings,
    tableProjection: {
      ...fixture.tableProjection,
      pieces: fixture.tableProjection.pieces.map((piece) => {
        const map = maps.get(piece.pieceId);
        return map && map !== identityPoint
          ? {
              ...piece,
              contours: piece.contours.map((contour) =>
                mapContour(
                  contour,
                  contour.role === 'sewing-boundary'
                    ? map.sewing ?? map
                    : contour.role === 'cut-boundary'
                      ? map
                      : map.drawing ?? map,
                ),
              ),
            }
          : piece;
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

const finishFeatures = ({
  folds,
  strokes,
}: ReturnType<typeof projectEdgeFinishes>): CadTablePieceFeatures['internal'] => [
  ...folds,
  ...strokes.map(({ kind, points }) => ({
    kind: 'internal' as const,
    label: EDGE_FINISH_STITCH_PREFIX + edgeFinishLabels[kind],
    pts: points,
    closed: false,
    origin: 'operator' as const,
    ranges: [],
    confidence: 1,
  })),
];

export function withEdgeFinishes(
  fixture: ShirtFixture,
  piece: Piece,
  edit: ShirtPieceEdit,
  edgeFinishes: readonly ShirtEdgeFinish[],
): ShirtPieceEdit {
  const next = { ...edit, edgeFinishes: edgeFinishes.length ? edgeFinishes : undefined };
  if (!edit.allowanceProfile) return next;
  const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  const vertices = piece.contours[0].vertices;
  const stations = allowanceStations(
    fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === piece.pieceId),
    vertices,
    fixture.pieceFeatures.get(key)?.seamAllowance?.sewing,
  );
  const added = edgeFinishes.filter(
    ({ from }) => !edit.edgeFinishes?.some((finish) => finish.from === from),
  );
  return {
    ...next,
    allowanceProfile: freeHemEdges(
      stations,
      edit.allowanceProfile,
      finishesOnStations(vertices, stations, added),
    ),
  };
}
