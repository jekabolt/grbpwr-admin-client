import { collarSourceIds, collarUnitIds } from './collar-unit-ids';
import { reinforcementCenterline, reinforcementGain, reinforcementShape } from './reinforcement';
import { waistbandElastic, waistbandMaterial } from './waistband';
import { startClosedWaistband } from './fashioncraft-waistband-start';
import { markPath } from './pattern-marks';
import { insertClothCreases, resolveFoldAxis, savedClothFolds, splitClothEdge, type ClothFoldLine } from './cloth-fold';
import { lacingRoutes, lacingRungs } from './hardware';
import { zipIsClosedAt, zipperClosedRuns, type Zipper } from './zipper';
import { applyZipperFoldPose, zipperFoldConstruction, zipperFoldStitches } from './zipper-fold';
import type { FashionCraftPlacketForming } from './fashioncraft-placket-forming';
import { dartMix } from './darts';
import { appendHemStrips } from './hem-mesh';
import {
  authoredCollarRollMeshPaths,
  type FashionCraftCollarForming,
} from './fashioncraft-collar-forming';
import { draftMPlacketFold } from './draft-m-placket-fold';
import { defaultCollarOuterSeam } from './fashioncraft-collar-facing';
import { draftMLowerHem } from './draft-m-lower-hem';
import { addSewingLine, type NeedleStation, type SewingLine } from './fashioncraft-sewing-line';
import { canonicalShirtYokePlan, planAuthoredYoke, type AuthoredYokeRoles } from './fashioncraft-authored-yoke';
import { unfoldShirtForFitting } from './cut-on-fold';
import type { FashionCraftArtworkFold, FashionCraftLateCloth } from './fashioncraft-finished-back';
import { allowancePressConflict, markedShellSide, pairShirtPatternSeam, stitchingStationRuns, usedFittingCut, useFittingNotches, usesLegacyDraftMSewingLine } from './fashioncraft-pattern-seams';
import { allowancePressAngle } from './seam-pressing';
import { shirtConstructionFeatures, shirtStitchingContour, shirtUnverifiedStitchPieces } from './sewing';
import type { SewingPathStation } from './pair-sewing-paths';
import type { ShirtHemStrip } from './edge-finishing';
import { pairSeamChain } from './seam-chain';
import cdt2d, { type Cdt2dEdge, type Cdt2dPoint, type Cdt2dTriangle } from 'cdt2d';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { DxfGarmentExplicitPiecePlacementV1 } from 'lib/cloth/domain/dxf-garment-assembly-explicit-placement-stage-v1';
import { prewrapSleeveV1, type SleevePrewrapInputV1 } from 'components/managers/lekalo/vendor/lib/cloth/domain/sleeve-prewrap-v1';
import {
  createGarmentInteriorLatticePlanV1,
  GARMENT_INTERIOR_LATTICE_GEOMETRY_V1,
  GARMENT_INTERIOR_LATTICE_REQUEST_V1,
  GarmentInteriorLatticeErrorV1,
  generateGarmentInteriorLatticeV1,
} from 'lib/cloth/mesh/triangulation/garment-interior-lattice-v1';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { simplify } from 'lib/pattern-import/write/geom';
import { distanceToPolyline, pathOf, resampled } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { applyShirtTorsoStart } from './torso-placement';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

export type FashionCraftAllowanceSeating = Readonly<{
  operation: number;
  startFrame: number;
  endFrame: number;
  angleDegrees: number;
  stiffness: number;
  stations: readonly Readonly<{
    edge: Vec2;
    shell: number;
    tip: number;
    yokeEdge: Vec2;
    yokeShell: number;
    facingEdge: Vec2;
    facingShell: number;
  }>[];
}>;

export type FashionCraftOptions = Readonly<{
  allowanceSeating?: FashionCraftAllowanceSeating;
  sewingFramesPerOperation?: number;
  sewingFramesByOperation?: Readonly<Record<number, number>>;
  sewingApproachByOperation?: Readonly<
    Record<
      number,
      readonly Readonly<{
        frames: number;
        stiffnessScale: number;
      }>[]
    >
  >;
  contactLayerTackIds?: readonly string[];
  contactSewingOperations?: readonly number[];
  contactLapSewingOperations?: readonly number[];
  yokeTurns?: readonly Readonly<{
    panelId: string;
    opposedPanelId: string;
    edges: readonly Vec2[];
    tips: readonly number[];
    towardBody: boolean;
    afterOperation: number;
    angleDegrees: number;
    weightScale: number;
  }>[];
  drapeFrames?: number;
  frameEvery?: number;
  iterations?: number;
  maxSubsteps?: number;
  drapeFabric?: string;
  panelFabrics?: Readonly<Record<string, Readonly<{ preset: string; grainDegrees: number }>>>;
  closureAfterOperation?: number;
  closureFinishingStiffnessNPerM?: Readonly<Record<string, number>>;
  holdPanelsUntilFirstSeam?: readonly string[];
  pinnedVertices?: readonly number[];
  hemCreases?: readonly Vec2[];
  cuffCreasePress?: Readonly<{
    operations: readonly number[];
    weightScale: number;
    angleDegrees: number;
  }>;
  placketForming?: FashionCraftPlacketForming;
  pressedAllowanceCreases?: readonly Vec2[];
  fabricFoldCreases?: readonly Readonly<{ edge: Vec2; angleDegrees: number; fixedVertex: number; foldStep: number }>[];
  pressSeams?: Readonly<Record<string, number>>;
  pressSeamShellSides?: Readonly<Record<string, readonly [ShellSide, ShellSide]>>;
  drapeContactDistanceM?: Readonly<Record<string, number>>;
  collarNeedleFollow?: Readonly<{
    operations: readonly number[];
    rimOperation: number;
    carrierPanel: string;
    outerPanel: string;
    perVertexStrength: number;
    formedRollMemoryEdges?: readonly Vec2[];
  }>;
  collarForming?: FashionCraftCollarForming;
  assemblyFrontPanels?: readonly [string, string];
  lateClothAfterOperation?: number;
  interfacingCoverage?: Readonly<Record<string, number>>;
  quiltingPaddingMm?: Readonly<Record<string, number>>;
  stagePanelsUntilFirstSeam?: readonly string[];
}>;

type ShellSide = -1 | 1;
type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
type Triangle = readonly [number, number, number];
type ShirtPlacement = DxfGarmentExplicitPiecePlacementV1;
type ShirtPiece = ShirtFixture['pieces'][number];
type PanelRange = Readonly<{ pieceId: string; vertexOffset: number; vertexCount: number }>;

type FashionCraftSeam = Readonly<{
  id: string;
  operation: number;
  pairs: readonly Vec2[];
  chainMetrics?: Readonly<{ lengthsM: Vec2; weightsM: readonly number[] }>;
}>;

export type FashionCraftZipRail = FashionCraftSeam & Readonly<{
  group: string;
  arcs?: readonly Vec2[];
  endpoint?: number;
}>;

export type FashionCraftInput = Readonly<{
  version: 1;
  vertices: readonly Readonly<{ flat: Vec2; world: Vec3 }>[];
  triangles: readonly Triangle[];
  panels: readonly Readonly<{
    id: string;
    vertexStart: number;
    vertexCount: number;
    material?: string;
    sourcePieceId?: string;
  }>[];
  seams: readonly FashionCraftSeam[];
  zipperRails?: readonly FashionCraftZipRail[];
  elasticLines?: readonly Readonly<{
    vertices: readonly number[];
    ratio: number;
    strength: number;
  }>[];
  cords?: readonly Readonly<{ vertices: Vec2; restM: number }>[];
  reinforcementZones?: readonly Readonly<{
    pieceId: string;
    outlineM: readonly Vec2[];
    stiffness: number;
  }>[];
  body: Readonly<{ vertices: readonly Vec3[]; triangles: readonly Triangle[] }>;
  options?: FashionCraftOptions;
  yokeConstruction?: NonNullable<ReturnType<typeof planAuthoredYoke>>['construction'];
  artworkFold?: FashionCraftArtworkFold;
  /** Rendering metadata for covers already made of simulated garment triangles. */
  zipperClothFolds?: readonly string[];
  lateCloth?: FashionCraftLateCloth;
}>;

export function remapFashionCraftZipRails(
  rails: readonly FashionCraftZipRail[] | undefined,
  index: (vertex: number) => number | undefined,
) {
  if (!rails) return;
  const missing = new Set<string>();
  const mapped = rails.flatMap((rail) => {
    const pairs: Vec2[] = [];
    for (const [a, b] of rail.pairs) {
      const first = index(a);
      const second = index(b);
      const previous = pairs.at(-1);
      if (first === undefined || second === undefined || first === second ||
        (previous && first === previous[0] && second === previous[1])) {
        missing.add(rail.group);
        return [];
      }
      pairs.push([first, second]);
    }
    return [{ ...rail, pairs }];
  });
  return mapped.filter(({ group }) => !missing.has(group));
}

export function zipperRailRuns(rail: FashionCraftZipRail, zip: Zipper) {
  return rail.endpoint === undefined
    ? zipperClosedRuns(zip, rail.pairs.length, rail.arcs, rail.chainMetrics)
    : zipIsClosedAt(zip, rail.endpoint) ? [{ from: 0, to: rail.pairs.length, metrics: undefined }] : [];
}

export function zipperRailSeams(rail: FashionCraftZipRail, zip: Zipper) {
  return zipperRailRuns(rail, zip).map(({ from, to, metrics }, index): FashionCraftSeam => ({
    id: index === 0 ? rail.id : rail.id + ':zip:' + index,
    operation: rail.operation,
    pairs: rail.pairs.slice(from, to),
    ...(metrics ? { chainMetrics: metrics } : {}),
  }));
}

// Sampling of the native cut tolerates sub-millimetre DXF subdivisions, while seam stations
// selected from the exact authored spans remain explicitly represented in the triangle mesh.
const seamSpacingMm = 14;
const outlineSpacingMm = 25;
const outlineToleranceMm = 0.2;
const sameStationMm = 1e-6;
const generatedBoundaryToleranceMm = 1 / OFFSET_SCALE;
const sleeveSewingFrames = { 90: 6, 100: 6, 110: 6, 120: 6, 130: 6, 140: 6, 150: 6, 160: 6 };
const draftMFinishedRuns = new Set([10, 20, 30, 40, 100, 160, 200]);

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: ShirtPoint, b: ShirtPoint, t: number): ShirtPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const cross = (a: Cdt2dPoint, b: Cdt2dPoint, c: Cdt2dPoint) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export function initialFashionCraftPlacements(fixture: ShirtFixture): readonly ShirtPlacement[] {
  return fixture.pieces.map(({ pieceId, positionM, rotationRad, sourceCenterMm }) => {
    const rotation = new Matrix4().makeRotationFromQuaternion(
      new Quaternion().setFromEuler(new Euler(...rotationRad)),
    ).elements;
    return {
      pieceId,
      sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
      translationM: positionM,
      rotationRowMajor: [
        rotation[0],
        rotation[4],
        rotation[8],
        rotation[1],
        rotation[5],
        rotation[9],
        rotation[2],
        rotation[6],
        rotation[10],
      ],
    };
  });
}

function samePlacement(placed: ShirtPlacement, original: ShirtPlacement | undefined) {
  return (
    original !== undefined &&
    placed.sourceOriginM.every((value, i) => value === original.sourceOriginM[i]) &&
    placed.rotationRowMajor.every((value, i) => value === original.rotationRowMajor[i]) &&
    placed.translationM.every((value, i) => value === original.translationM[i])
  );
}

type Station = { arc: number; node: number };

function sampleSide(side: ShirtSide, count: number, reverse: boolean, total: number) {
  const [start, end] = side.range;
  return Array.from({ length: count + 1 }, (_, index): Station => {
    const t = (reverse ? count - index : index) / count;
    const mm = ((start + (end - start) * t) % 1) * total;
    return { arc: total - mm < sameStationMm ? 0 : mm, node: -1 };
  });
}

function closestIndex(count: number, distanceAt: (index: number) => number) {
  let closest = 0;
  let distance = Infinity;
  for (let index = 0; index < count; index++) {
    const candidate = distanceAt(index);
    if (candidate < distance) {
      closest = index;
      distance = candidate;
    }
  }
  return closest;
}

export function backYokePleatPairs(
  pairs: readonly Vec2[],
  vertices: FashionCraftInput['vertices'],
  notches: readonly ShirtPoint[],
): readonly Vec2[] {
  const station = notches.map(({ x, y }) =>
    closestIndex(pairs.length, (index) => {
      const [u, v] = vertices[pairs[index]![1]]!.flat;
      return Math.hypot(u - x * 0.001, v - y * 0.001);
    }),
  );
  const [first, middle, last] = station.sort((a, b) => a - b);
  if (
    first === undefined ||
    middle === undefined ||
    last === undefined ||
    first === 0 ||
    first === middle ||
    middle === last ||
    last === pairs.length - 1
  )
    throw new Error('The three back pleat marks need distinct stations along the yoke seam.');

  const stationArcs = (side: 0 | 1) => {
    const length = [0];
    for (let index = 1; index < pairs.length; index++) {
      const [a, b] = vertices[pairs[index - 1]![side]]!.flat;
      const [c, d] = vertices[pairs[index]![side]]!.flat;
      length.push(length[index - 1]! + Math.hypot(c - a, d - b));
    }
    return length;
  };
  const yoke = stationArcs(0);
  const back = stationArcs(1);
  const intake = back[last]! - back[first]!;
  const joinedLength = back[first]! + (back.at(-1)! - back[last]!);
  // Both outer notches meet on the yoke. The fabric between them remains free to fold.
  return pairs.flatMap(([, vertex], index): Vec2[] => {
    if (index > first && index < last) return [];
    const sewnArc = index === last ? back[first]! : back[index]! - (index > last ? intake : 0);
    const target = (sewnArc / joinedLength) * yoke.at(-1)!;
    const match = closestIndex(yoke.length, (i) => Math.abs(yoke[i]! - target));
    return [[pairs[match]![0], vertex]];
  });
}

function physicalCut(piece: ShirtPiece, outline: readonly ShirtPoint[]): ShirtPiece {
  const arcs = [0];
  for (let i = 0; i < outline.length; i++)
    arcs.push(arcs[i]! + distance(outline[i]!, outline[(i + 1) % outline.length]!));
  const total = arcs.at(-1)!;
  const cut = piece.contours[0];
  const vertices = outline.map((pointMm, ordinal) => ({
    pointMm,
    ordinal,
    vertexId: `${cut.contourId}:allowance:${ordinal}`,
    normalizedArc: arcs[ordinal]! / total,
  }));
  return { ...piece, total, contours: [{ ...cut, vertices }] };
}

function pointOnCut(piece: ShirtPiece, arc: number) {
  const path = piece.contours[0].vertices;
  const after = path.findIndex(({ normalizedArc }) => normalizedArc > arc / piece.total);
  const next = after < 0 ? 0 : after;
  const i = next > 0 ? next - 1 : path.length - 1;
  const a = path[i]!,
    b = path[next]!;
  const from = a.normalizedArc * piece.total;
  const to = (next > 0 ? b.normalizedArc : 1) * piece.total;
  return mix(a.pointMm, b.pointMm, (arc - from) / (to - from));
}

function boundaryStation(piece: ShirtPiece, point: ShirtPoint, cornerTolerance = 0) {
  const path = piece.contours[0].vertices;
  let nearest = { arc: 0, gap: Infinity };
  for (let i = 0; i < path.length; i++) {
    const a = path[i]!,
      b = path[(i + 1) % path.length]!;
    const dx = b.pointMm.x - a.pointMm.x,
      dy = b.pointMm.y - a.pointMm.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-8) continue;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((point.x - a.pointMm.x) * dx + (point.y - a.pointMm.y) * dy) / (length * length),
      ),
    );
    const gap = Math.hypot(point.x - a.pointMm.x - t * dx, point.y - a.pointMm.y - t * dy);
    if (gap < nearest.gap) {
      const along = t * length;
      const snapped = along < cornerTolerance ? 0 : length - along < cornerTolerance ? length : along;
      nearest = { arc: (a.normalizedArc * piece.total + snapped) % piece.total, gap };
    }
  }
  return nearest;
}

function delayedHemCreases(
  flat: readonly Cdt2dPoint[],
  triangles: readonly Cdt2dTriangle[],
  hemPose: ReadonlyMap<number, readonly [number, number, number]>,
  hems: readonly Readonly<{ edge: Cdt2dEdge; foldStep: number }>[],
) {
  type Crease = NonNullable<FashionCraftOptions['fabricFoldCreases']>[number];
  const xyz = (index: number) => {
    const point = hemPose.get(index);
    return point ? new Vector3(...point) : new Vector3(...flat[index]!, 0);
  };
  return hems.map(({ edge: [a, b], foldStep }): Crease => {
    const incident = triangles.flatMap(([u, v, w]) =>
      ([[u, v, w], [v, w, u], [w, u, v]] as const).filter(([i, j]) =>
        (i === a && j === b) || (i === b && j === a),
      ),
    );
    if (incident.length !== 2)
      throw new Error('The hem needs two attached cloth faces at its fold line.');
    const [u, v, left] = incident[0]!;
    const right = incident[1]![2];
    const start = xyz(u);
    const axis = xyz(v).sub(start).normalize();
    const leftNormal = axis.clone().cross(xyz(left).sub(start)).normalize();
    const rightNormal = xyz(right).sub(start).cross(axis).normalize();
    const angle = Math.atan2(leftNormal.clone().cross(rightNormal).dot(axis), leftNormal.dot(rightNormal));
    const angleDegrees = angle * 180 / Math.PI;
    return {
      edge: [a, b],
      angleDegrees: Math.max(-175, Math.min(175, angleDegrees)),
      fixedVertex: Math.min(left, right),
      foldStep,
    };
  });
}

function meshPanel(
  piece: ShirtPiece,
  stations: Station[],
  pins: NonNullable<ShirtFixture['authoredPins']>,
  hems: readonly ShirtHemStrip[],
  reduceInterior: boolean,
  signal?: AbortSignal,
  sewingLine?: SewingLine,
  needleStations: readonly NeedleStation[] = [],
  allowanceLines: readonly SewingLine[] = [],
  clothFolds: readonly ClothFoldLine[] = [],
) {
  const points = piece.contours[0].vertices.map(({ pointMm, normalizedArc }) => ({
    point: pointMm,
    arc: normalizedArc * piece.total,
  }));
  for (const { sewing } of hems) {
    for (const endpoint of sewing) {
      const station = boundaryStation(piece, endpoint, generatedBoundaryToleranceMm);
      if (station.gap > generatedBoundaryToleranceMm)
        throw new Error('A 3D hem endpoint must be on the outline.');
      stations.push({ arc: station.arc, node: -1 });
    }
  }
  for (const { point } of sewingLine?.knifePleat?.boundary ?? []) {
    const nearest = boundaryStation(piece, point);
    if (nearest.gap > 1e-5) throw new Error('The fold does not match the cut outline.');
    stations.push({ arc: nearest.arc, node: -1 });
  }
  const first = points[0]!;
  const stationGroups: { arc: number; stations: Station[] }[] = [{ arc: 0, stations: [] }];
  for (const station of stations.sort((a, b) => a.arc - b.arc)) {
    const last = stationGroups.at(-1)!;
    if (station.arc - last.arc < sameStationMm) last.stations.push(station);
    else stationGroups.push({ arc: station.arc, stations: [station] });
  }
  stationGroups.push({ arc: piece.total, stations: [] });

  const full = [...points, { point: first.point, arc: piece.total }];
  let segment = 0;
  function pointAt(arc: number): ShirtPoint {
    while (segment < full.length - 2 && full[segment + 1]!.arc <= arc) segment++;
    const a = full[segment]!;
    const b = full[segment + 1]!;
    return mix(a.point, b.point, (arc - a.arc) / (b.arc - a.arc));
  }
  const boundary: ShirtPoint[] = [];
  for (let i = 0; i + 1 < stationGroups.length; i++) {
    const begin = stationGroups[i]!;
    const end = stationGroups[i + 1]!;
    const beginPoint = pointAt(begin.arc);
    const middle: ShirtPoint[] = [];
    for (let n = segment + 1; full[n]!.arc < end.arc - sameStationMm; n++) {
      middle.push(full[n]!.point);
    }
    const endPoint = pointAt(end.arc);
    const simplified = simplify([beginPoint, ...middle, endPoint], false, outlineToleranceMm);
    for (const mark of begin.stations) mark.node = boundary.length;
    for (let index = 1; index < simplified.length; index++) {
      const a = simplified[index - 1]!;
      const b = simplified[index]!;
      const steps = Math.ceil(distance(a, b) / outlineSpacingMm);
      for (let step = 0; step < steps; step++) boundary.push(mix(a, b, step / steps));
    }
  }
  const origin = piece.sourceCenterMm;
  const materialBoundary = boundary.map(
    (point): Cdt2dPoint => [point.x - origin.x, point.y - origin.y],
  );
  const edges = materialBoundary.map((_, i): Cdt2dEdge => [i, (i + 1) % materialBoundary.length]);
  const task = createGarmentInteriorLatticePlanV1({
    version: GARMENT_INTERIOR_LATTICE_REQUEST_V1,
    pieceId: piece.pieceId,
    loops: [
      {
        loopId: piece.contours[0].contourId,
        role: 'shell',
        vertices: materialBoundary.map(([x, y], index) => ({
          positionMm: [Math.fround(x) || 0, Math.fround(y) || 0],
          boundaryVertexId: `${piece.pieceId}:${index}`,
        })),
      },
    ],
  });
  const flat = materialBoundary.slice();
  try {
    for (const { positionMm } of generateGarmentInteriorLatticeV1(task).points) {
      if (reduceInterior) {
        // Sample a 50 mm triangular lattice from the normal 25 mm grid. Boundary stations
        // and seam pairs use the same coordinates on both resolutions.
        const { spacingMm, rowHeightMm } = GARMENT_INTERIOR_LATTICE_GEOMETRY_V1;
        const row = Math.round(positionMm[1] / rowHeightMm);
        const column = Math.round(positionMm[0] / spacingMm);
        if (row % 2 !== 0 || (column - row / 2) % 2 !== 0) continue;
      }
      flat.push([positionMm[0], positionMm[1]]);
    }
  } catch (error) {
    // A narrow collar can have no interior point at the garment-wide lattice spacing.
    if (!(error instanceof GarmentInteriorLatticeErrorV1) || error.code !== 'empty-result')
      throw error;
  }
  const pinNodes = new Set<number>();
  for (const { points, scope } of pins) {
    if (scope) {
      const ring = points.slice(0, -1);
      flat.forEach(([x, y], i) => {
        if (scope === 'piece' || inside({ x: x + origin.x, y: y + origin.y }, ring))
          pinNodes.add(i);
      });
      continue;
    }
    const [point] = points;
    if (!point) continue;
    const local: Cdt2dPoint = [point.x - origin.x, point.y - origin.y];
    const existing = flat.findIndex(([u, v]) => Math.hypot(u - local[0], v - local[1]) < 0.1);
    if (existing >= 0) pinNodes.add(existing);
    else {
      pinNodes.add(flat.length);
      flat.push(local);
    }
  }
  signal?.throwIfAborted();
  for (const station of needleStations) {
    const x = station.point.x - origin.x,
      y = station.point.y - origin.y;
    const index = flat.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 1e-6);
    station.node = index >= 0 ? index : flat.push([x, y]) - 1;
  }
  const zipperStitches = allowanceLines.flatMap(({ zipperFold }) => {
    if (!zipperFold) return [];
    const stitches = zipperFoldStitches(zipperFold, boundary);
    if (stitches.length < 2) return [];
    const nodeAt = ({ x, y }: ShirtPoint) => {
      const local: Cdt2dPoint = [x - origin.x, y - origin.y];
      const index = flat.findIndex(([u, v]) => Math.hypot(u - local[0], v - local[1]) < 0.002);
      return index >= 0 ? index : flat.push(local) - 1;
    };
    return [{
      id: zipperFold.id,
      pairs: stitches.map(([front, back]): Vec2 => [nodeAt(front), nodeAt(back)]),
    }];
  });
  const outlineEdges = [...edges];
  const sewing = [sewingLine, ...allowanceLines].flatMap((line) =>
    line ? [{ ...addSewingLine(line, flat, edges, origin), pressed: line.pressed, zipper: Boolean(line.zipperFold), allowancePress: line.allowancePress }] : [],
  );
  const foldLines = clothFolds.map((line) => {
    const axis = resolveFoldAxis(line.path, boundary);
    if (!axis) throw new Error('Review the saved fold on ' + piece.pieceId + '. Its line must cross the cut outline.');
    return { ...line, path: axis.path };
  });
  const previousVertexCount = flat.length;
  const foldRuns = insertClothCreases(flat, edges, foldLines, origin);
  for (const { points, scope } of pins) {
    if (!scope) continue;
    const ring = points.slice(0, -1);
    for (let i = previousVertexCount; i < flat.length; i++) {
      const [x, y] = flat[i]!;
      if (scope === 'piece' || inside({ x: x + origin.x, y: y + origin.y }, ring))
        pinNodes.add(i);
    }
  }
  const stripOffset = flat.length;
  const stripVertices = hems.length ? flat.slice() : flat;
  const stripTriangles: Cdt2dTriangle[] = [];
  const stripBoundary = (hems.length && foldRuns.length
    ? outlineEdges.flatMap((edge) => splitClothEdge(flat, edge))
    : outlineEdges
  ).map(([a]) => a);
  const strips = appendHemStrips(hems, origin, stripBoundary, stripVertices, stripTriangles);
  const casingRows: { band: string; pairs: Cdt2dEdge[] }[] = [];
  for (const { band, row } of strips.casingLips) {
    let run: Cdt2dEdge[] = [];
    for (const lip of row) {
      const [x, y] = strips.folded.get(lip)!;
      const point = { x: x + origin.x, y: y + origin.y };
      if (!inside(point, boundary) || distanceToPolyline(point, boundary, true) < 0.015) {
        if (run.length > 1) casingRows.push({ band, pairs: run });
        run = [];
        continue;
      }
      const existing = flat.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 1e-6);
      const shell = existing >= 0 ? existing : flat.push([x, y]) - 1;
      if (run.at(-1)?.[0] !== shell) run.push([shell, lip]);
    }
    if (run.length > 1) casingRows.push({ band, pairs: run });
  }
  let area = 0;
  const visited = new Uint8Array(flat.length);
  const triangles = cdt2d(flat, edges, {
    delaunay: true,
    interior: true,
    exterior: sewing.length > 0 || foldRuns.length > 0,
  })
    .filter((face) => {
      if (!sewing.length && !foldRuns.length) return true;
      // cdt2d's parity filter treats every constraint as a boundary. The sewing
      // line lies inside the cut, so only the outer cut decides face inclusion.
      const [i, j, k] = face;
      const a = flat[i]!,
        b = flat[j]!,
        c = flat[k]!;
      if (Math.abs(cross(a, b, c)) < 1e-7) return false;
      return inside(
        { x: (a![0] + b![0] + c![0]) / 3 + origin.x, y: (a![1] + b![1] + c![1]) / 3 + origin.y },
        boundary,
      );
    })
    .map(([i, j, k]): Cdt2dTriangle => {
      const twiceArea = cross(flat[i]!, flat[j]!, flat[k]!);
      if (!Number.isFinite(twiceArea) || Math.abs(twiceArea) < 1e-7)
        throw new Error(`Degenerate cloth triangle on ${piece.pieceId}.`);
      visited[i] = visited[j] = visited[k] = 1;
      area += Math.abs(twiceArea);
      return twiceArea > 0 ? [i, j, k] : [i, k, j];
    });
  const boundaryArea = Math.abs(
    outlineEdges.reduce((sum, [i, j]) => {
      const a = flat[i]!;
      const b = flat[j]!;
      return sum + a[0] * b[1] - a[1] * b[0];
    }, 0),
  );
  if (visited.includes(0) || Math.abs(area - boundaryArea) > boundaryArea * 1e-8)
    throw new Error(`Cloth triangles do not cover the cut outline on ${piece.pieceId}.`);
  const shift = flat.length - stripOffset;
  const vertex = (index: number) => (index < stripOffset ? index : index + shift);
  const hemPose = new Map(Array.from(strips.folded, ([index, v]) => [vertex(index), v]));
  const folded = new Map(hemPose);
  const creases = strips.creases.map(([a, b]): Cdt2dEdge => [vertex(a), vertex(b)]);
  const hemFoldSteps = creases.map((edge, index) => ({ edge, foldStep: strips.foldSteps[index]! }));
  const casingEnds = strips.casingEnds.map((end) => ({ ...end, raw: vertex(end.raw) }));
  const casingStitches = casingRows.map(({ band, pairs }) => ({
    band,
    pairs: pairs.map(([shell, lip]): Cdt2dEdge => [shell, vertex(lip)]),
  }));
  if (hems.length) {
    flat.push(...stripVertices.slice(stripOffset));
    for (const [a, b, c] of stripTriangles) triangles.push([vertex(a), vertex(b), vertex(c)]);
  }
  const pressedCreases: Cdt2dEdge[] = [];
  const zipperPose = new Map<number, readonly [number, number, number]>();
  if (sewing.length) {
    for (const [index, point] of flat.entries()) {
      for (const line of sewing) {
        const foldedPoint = line.fold(point);
        if (!foldedPoint) continue;
        (line.zipper ? zipperPose : folded).set(index, foldedPoint);
        break;
      }
    }
    const seen = new Set(creases.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
    for (const { creases: lineEdges, pressed, allowancePress } of sewing) {
      if (allowancePress) continue;
      for (const [a, b] of foldRuns.length ? lineEdges.flatMap((edge) => splitClothEdge(flat, edge)) : lineEdges) {
        const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        creases.push([a, b]);
        if (pressed) pressedCreases.push([a, b]);
      }
    }
  }
  const fabricFoldCreases: NonNullable<FashionCraftOptions['fabricFoldCreases']>[number][] = [];
  const pressedRuns = sewing.filter(({ allowancePress }) => allowancePress);
  if (foldRuns.length || pressedRuns.length) {
    const edgeKey = (a: number, b: number) => Math.min(a, b) + ':' + Math.max(a, b);
    const uses = new Map<string, number[]>();
    for (const [a, b, c] of triangles) {
      for (const [u, v, opposite] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
        const key = edgeKey(u, v);
        const attached = uses.get(key) ?? [];
        attached.push(opposite);
        uses.set(key, attached);
      }
    }
    const claimed = new Map<string, number>();
    for (const [index, run] of foldRuns.entries()) {
      const { fold } = foldLines[index]!;
      const angleDegrees = fold.toward === 'inside' ? fold.angle : -fold.angle;
      const previous = fabricFoldCreases.length;
      for (const [a, b] of run) {
        const key = edgeKey(a, b);
        const attached = uses.get(key);
        if (attached?.length !== 2) continue;
        if (claimed.has(key))
          throw new Error('Review the saved folds on ' + piece.pieceId + '. Two folds share the same line.');
        claimed.set(key, angleDegrees);
        const fixedVertex = attached.find((node) =>
          cross(flat[a]!, flat[b]!, flat[node]!) * fold.side < 0);
        if (fixedVertex === undefined) throw new Error('The saved fold has no stationary side on ' + piece.pieceId + '.');
        fabricFoldCreases.push({ edge: [a, b], angleDegrees, fixedVertex, foldStep: index });
      }
      if (previous === fabricFoldCreases.length)
        throw new Error('Review the saved fold on ' + piece.pieceId + '. It has no internal mesh edges.');
    }
    for (const { creases: lineEdges, allowancePress } of pressedRuns) {
      const { shellSide, angleDegrees } = allowancePress!;
      for (const [a, b] of lineEdges.flatMap((edge) => splitClothEdge(flat, edge))) {
        const key = edgeKey(a, b);
        const attached = uses.get(key);
        if (attached?.length !== 2) continue;
        const previousAngle = claimed.get(key);
        if (previousAngle !== undefined) {
          if (previousAngle !== angleDegrees)
            throw new Error('Review the fold and allowance press on ' + piece.pieceId + '. They share a stitch line.');
          continue;
        }
        const fixedVertex = attached.find((node) =>
          cross(flat[a]!, flat[b]!, flat[node]!) * shellSide > 0);
        if (fixedVertex === undefined) continue;
        claimed.set(key, angleDegrees);
        fabricFoldCreases.push({ edge: [a, b], angleDegrees, fixedVertex, foldStep: 0 });
      }
    }
  }
  return { flat, triangles, pinNodes, folded, creases, pressedCreases, casingEnds, casingStitches, zipperPose, zipperStitches, fabricFoldCreases, hemPose, hemFoldSteps };

}

function applyPlacement(
  flatMm: readonly [number, number, number?],
  center: ShirtPoint,
  placement: ShirtPlacement,
): Vec3 {
  const { sourceOriginM, rotationRowMajor: r, translationM: t } = placement;
  const x = (flatMm[0] + center.x) * 0.001 - sourceOriginM[0];
  const y = (flatMm[1] + center.y) * 0.001 - sourceOriginM[1];
  const z = (flatMm[2] ?? 0) * 0.001 - sourceOriginM[2];
  return [
    t[0] + r[0] * x + r[1] * y + r[2] * z,
    t[1] + r[3] * x + r[4] * y + r[5] * z,
    t[2] + r[6] * x + r[7] * y + r[8] * z,
  ];
}

function smoothStep(low: number, high: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Tight, collision-checked starting geometry of the default M mannequin in its rest pose. */
function bringShirtShouldersAndCollarCloser(
  world: Float32Array,
  ranges: readonly PanelRange[],
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  wrapLinkedCollar: boolean,
) {
  const unchanged = (id: string) => {
    const placed = placements.find(({ pieceId }) => pieceId === id);
    return (
      placed !== undefined &&
      samePlacement(
        placed,
        defaults.find(({ pieceId }) => pieceId === id),
      )
    );
  };
  // Move both layers of each pair together to preserve the facing clearance.
  const moveYoke = unchanged('BP') && unchanged('BP_2');
  const collar = wrapLinkedCollar ? collarUnitIds : collarSourceIds.every(unchanged) ? collarSourceIds : [];
  const shoulderRiseM = 0.038;
  for (const { pieceId, vertexOffset, vertexCount } of ranges) {
    const front = (pieceId === 'FP_R' || pieceId === 'FP_L') && unchanged(pieceId);
    const yoke = moveYoke && (pieceId === 'BP' || pieceId === 'BP_2');
    const collarPanel = collar.some((id) => id === pieceId);
    if (!front && !yoke && !collarPanel) continue;
    for (let i = vertexOffset; i < vertexOffset + vertexCount; i++) {
      const at = i * 4;
      const x = world[at]!;
      const y = world[at + 1]!;
      const z = world[at + 2]!;
      if (front || yoke) {
        // Keep the torso sides under the prior wrap. The back ramp starts above the
        // overlap with the lower back panel, which would otherwise cross the facing.
        const blend = front ? smoothStep(1.09, 1.34, y) : smoothStep(1.274, 1.342, y);
        const targetDepthM = front ? 0.15 : pieceId === 'BP' ? -0.135 : -0.135 + 0.02;
        world[at + 1] = y + blend * shoulderRiseM;
        world[at + 2] = z + blend * (targetDepthM - z);
      } else {
        // Turn the collar into an open arc around the neck. Its midpoint starts
        // behind the neck and its two ends stay in front for the placket seams.
        const azimuth = x * 11.3;
        const radialOffsetM = (z - 0.18) * 0.43;
        world[at] = Math.sin(azimuth) * (0.11 + radialOffsetM);
        world[at + 1] = y + 0.014;
        world[at + 2] = 0.026 - Math.cos(azimuth) * (0.115 + radialOffsetM);
      }
    }
  }
}

function unpackTriples(array: ArrayLike<number>): Vec3[] {
  return Array.from({ length: array.length / 3 }, (_, i) => [
    array[3 * i]!,
    array[3 * i + 1]!,
    array[3 * i + 2]!,
  ]);
}

function endpoints(side: ShirtSide): readonly [Vec2, Vec2] {
  const first = side.samples[0]!;
  const last = side.samples.at(-1)!;
  return [
    [first.x, first.y],
    [last.x, last.y],
  ];
}

export function prepareFashionCraftInput(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  { bodyPositionsM, bodyTriangles }: { bodyPositionsM: Float32Array; bodyTriangles: Uint32Array },
  {
    useDefaultTorso = false,
    stageDefaultCollar = false,
    gradedSleeveClearanceM = 0,
    reduceInterior = true,
    fineInteriorPieceId,
    signal,
    simulation,
    authoredYoke,
    authoredCollar,
    placementSeams,
  }: {
    useDefaultTorso?: boolean;
    stageDefaultCollar?: boolean;
    gradedSleeveClearanceM?: number;
    placementSeams?: readonly ShirtSeam[];
    reduceInterior?: boolean;
    fineInteriorPieceId?: string;
    signal?: AbortSignal;
    simulation?: FashionCraftOptions;
    authoredYoke?: AuthoredYokeRoles;
    authoredCollar?: readonly [string, string];
  } = {},
): FashionCraftInput {
  signal?.throwIfAborted();
  if (
    bodyPositionsM.length < 48 ||
    bodyPositionsM.length % 3 !== 0 ||
    bodyTriangles.length < 12 ||
    bodyTriangles.length % 3 !== 0 ||
    bodyPositionsM.some((value) => !Number.isFinite(value)) ||
    bodyTriangles.some((value) => value >= bodyPositionsM.length / 3)
  )
    throw new Error('Lekalo mannequin geometry is unavailable.');

  const unverified = new Set(fixture.seams
    .filter(({ stitchOn }) => stitchOn !== 'cut')
    .flatMap((seam) => shirtUnverifiedStitchPieces(fixture, seam)));
  if (unverified.size) {
    const names = [...unverified].map((id) => fixture.pieceDisplayNames.get(id) ?? id).join(', ');
    throw new Error(`Verify the stitch line for ${names} before fitting. The DXF stitch contour is ambiguous or incomplete.`);
  }
  fixture = unfoldShirtForFitting(fixture);
  for (const seam of fixture.seams) {
    if (!seam.allowancePress) continue;
    const conflict = allowancePressConflict(fixture, seam, seam.allowancePress);
    if (conflict)
      throw new Error('Review allowance press on #' + seam.operationNumber + ' ' + seam.name +
        ' and #' + conflict.operationNumber + ' ' + conflict.name + '. They share the same strip.');
  }
  const pieceById = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
  const zipperConstruction = new Map(fixture.pieces.map((piece) => {
    const authoredCut = usedFittingCut(fixture, piece.pieceId);
    const outline = authoredCut ?? piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    return [piece.pieceId, { ...zipperFoldConstruction(fixture, piece.pieceId, outline), outlineSeed: outline, authoredCut }] as const;
  }));
  const physicalPieceById = new Map(fixture.pieces.map((piece) => {
    const { outline, outlineSeed, authoredCut } = zipperConstruction.get(piece.pieceId)!;
    return [piece.pieceId, authoredCut || outline !== outlineSeed ? physicalCut(piece, outline) : piece] as const;
  }));
  const stations = new Map(fixture.pieces.map(({ pieceId }) => [pieceId, [] as Station[]]));
  const interiorStations = new Map(
    fixture.pieces.map(({ pieceId }) => [pieceId, [] as NeedleStation[]]),
  );
  function physicalStation({ pieceId, pointMm, source }: SewingPathStation) {
    const piece = physicalPieceById.get(pieceId)!;
    // Keep sewing endpoints on the boundary after Clipper's grid rounding.
    // Reuse a nearby corner rather than creating a sliver at the same endpoint.
    const generated = piece !== pieceById.get(pieceId);
    const boundaryTolerance = fixture.allowanceProfiles?.has(pieceId) ? 0.002
      : generated ? generatedBoundaryToleranceMm : 1e-5;
    const edge = boundaryStation(piece, pointMm, generated ? boundaryTolerance : 0);
    const zipperAddsAllowance = zipperConstruction.get(pieceId)!.folds.length > 0;
    if (edge.gap < boundaryTolerance || (source === 'cut' && !zipperAddsAllowance)) {
      if (edge.gap > 0.02) throw new Error('The saved seam span no longer follows its cut.');
      const list = stations.get(pieceId)!;
      const station = { arc: edge.arc, node: -1 };
      list.push(station);
      return { pieceId, station };
    }
    const list = interiorStations.get(pieceId)!;
    let station = list.find(({ point }) => distance(point, pointMm) < 1e-6);
    if (!station) {
      station = { point: pointMm, node: -1 };
      list.push(station);
    }
    return { pieceId, station };
  }
  const constructedYoke = planAuthoredYoke(fixture, authoredYoke);
  const yoke = constructedYoke ?? canonicalShirtYokePlan(fixture);
  const allowanceLines = new Map<string, SewingLine[]>();
  const hemLines = new Map<string, SewingLine>();
  for (const piece of fixture.pieces) {
    const role = fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.block;
    if (piece.pieceId === authoredYoke?.back || role === 'BP_1') continue;
    const stations = draftMLowerHem(fixture, piece.pieceId);
    if (!stations.length) continue;
    const cut = physicalPieceById
      .get(piece.pieceId)!
      .contours[0].vertices.map(({ pointMm }) => pointMm);
    hemLines.set(piece.pieceId, {
      path: stations.map((point) => ({ point, node: -1 })),
      cut: [...cut, cut[0]!],
      hem: true,
    });
  }
  for (const piece of fixture.pieces) {
    const run = draftMPlacketFold(fixture, piece.pieceId);
    if (!run.length) continue;
    const cut = physicalPieceById
      .get(piece.pieceId)!
      .contours[0].vertices.map(({ pointMm }) => pointMm);
    allowanceLines.set(piece.pieceId, [
      {
        path: run.map((point) => ({ point, node: -1 })),
        cut: [...cut, cut[0]!],
        hem: true,
        pressed: true,
      },
    ]);
  }
  const pressSeamShellSides: Record<string, readonly [ShellSide, ShellSide]> = {};
  function captureAllowance(stations: readonly SewingPathStation[], stitchOnly: boolean, angleDegrees?: number) {
    const owner = stations[0]?.pieceId;
    if (
      !owner ||
      stations.length < 2 ||
      stations.some(({ pieceId, source }) => pieceId !== owner || source !== 'sewing')
    )
      return;
    // These two panels are retopologized after the authored knife pleat is prepared.
    if (angleDegrees === undefined && (owner === authoredYoke?.back || owner === authoredYoke?.facing)) return;
    const cut = physicalPieceById.get(owner)!.contours[0].vertices.map(({ pointMm }) => pointMm);
    const shellSide = angleDegrees === undefined ? undefined : markedShellSide(fixture, stations, cut);
    if (angleDegrees !== undefined && !shellSide) return;
    const line: SewingLine = {
      allowancePress: shellSide && angleDegrees !== undefined ? { shellSide, angleDegrees } : undefined,
      path: stations.map(({ pointMm }) => ({ point: pointMm, node: -1 })),
      cut: [...cut, cut[0]!],
      stitchOnly,
    };
    allowanceLines.set(owner, [...(allowanceLines.get(owner) ?? []), line]);
  }
  const stationPlan = fixture.seams.map<{
    id: string;
    operation: number;
    a: { pieceId: string; station: Station | NeedleStation }[];
    b: { pieceId: string; station: Station | NeedleStation }[];
    chainMetrics?: FashionCraftInput['seams'][number]['chainMetrics'];
    zipperArcsM?: readonly Vec2[];
  }>((seam) => {
    const { id, operationNumber, direction, sideA, sideB } = seam;
    const tagged = <T extends { node: number }>(station: T, pieceId: string) => ({
      station,
      pieceId,
    });
    const press = !seam.zipper && seam.stitchOn !== 'cut' ? seam.allowancePress : undefined;
    const pressAllowances = (a: readonly SewingPathStation[], b: readonly SewingPathStation[]) => {
      if (!press) return;
      for (const [side, stations] of [['a', a], ['b', b]] as const) {
        for (const run of stitchingStationRuns(stations)) {
          captureAllowance(run, true, allowancePressAngle(press, side));
        }
      }
    };
    const joint = yoke?.joints.get(id);
    if (joint) {
      const pathStation = (station: NeedleStation, pieceId: string): SewingPathStation =>
        ({ pieceId, pointMm: station.point, source: 'sewing', arcMm: 0, spanArcMm: 0, spanIndex: 0 });
      if (press) pressAllowances(
        joint.pairs.map(({ a }) => pathStation(a, sideA.pieceId)),
        joint.pairs.map(({ b }) => pathStation(b, sideB.pieceId)),
      );
      const pin = (station: NeedleStation, pieceId: string) => constructedYoke
        ? tagged(station, pieceId)
        : physicalStation(pathStation(station, pieceId));
      return {
        id,
        operation: operationNumber,
        a: joint.pairs.map(({ a }) => pin(a, sideA.pieceId)),
        b: joint.pairs.map(({ b }) => pin(b, sideB.pieceId)),
        chainMetrics: joint.chainMetrics,
      };
    }
    const spans = [sideA, ...(seam.sideATail ?? []), sideB, ...(seam.sideBTail ?? [])];
    const generated = spans.some(({ pieceId }) => pieceById.get(pieceId) !== physicalPieceById.get(pieceId));
    const needsAuthoredSewingLine = usesLegacyDraftMSewingLine(fixture, seam);
    const usesSewingLine = seam.stitchOn === 'sewing' ||
      (!seam.stitchOn && spans.some(({ pieceId }) =>
        fixture.allowanceProfiles?.has(pieceId) || shirtStitchingContour(fixture, pieceId),
      ));
    if (
      needsAuthoredSewingLine ||
      seam.proportional ||
      (seam.notchSections && seam.stitchOn !== 'cut') ||
      usesSewingLine ||
      (seam.stitchOn === 'cut' && generated) || press
    ) {
      const useNotches = useFittingNotches(fixture, seam);
      let pattern = pairShirtPatternSeam(
        fixture,
        seam,
        seamSpacingMm,
        seam.stitchOn ?? 'sewing',
        useNotches,
      );
      if (seam.proportional && pattern.status === 'matched' && pattern.pairs.length < 4) {
        // A very short self-seam may share one or both end vertices.
        const finerSpacing = Math.min(seamSpacingMm, Math.max(...pattern.chainMetrics.lengthsM) * 250);
        pattern = pairShirtPatternSeam(fixture, seam, finerSpacing, seam.stitchOn ?? 'sewing', useNotches);
      }
      if (pattern.status === 'ambiguous') throw new Error(`${seam.name}. ${pattern.message}`);
      const sideA = pattern.pairs.map(({ a }) => a);
      const sideB = pattern.pairs.map(({ b }) => b);
      if (press) pressAllowances(sideA, sideB);
      else if (needsAuthoredSewingLine && draftMFinishedRuns.has(operationNumber)) {
        // The collar's two curved leaves need to wrap the neckline before their edges turn.
        const stitchOnly = operationNumber === 200;
        captureAllowance(sideA, stitchOnly);
        captureAllowance(sideB, stitchOnly);
      }
      if (simulation?.pressSeams?.[id] && (needsAuthoredSewingLine || usesSewingLine)) {
        const a = markedShellSide(fixture, sideA);
        const b = markedShellSide(fixture, sideB);
        if (a && b) pressSeamShellSides[id] = [a, b];
      }
      return {
        id,
        operation: operationNumber,
        a: sideA.map(physicalStation),
        b: sideB.map(physicalStation),
        chainMetrics: pattern.chainMetrics,
        zipperArcsM: seam.zipper
          ? pattern.pairs.map(({ a, b }) => [a.arcMm / 1000, b.arcMm / 1000])
          : undefined,
      };
    }
    const onSpan = (side: ShirtSide, fraction: number) => {
      const [start, end] = side.range;
      const total = pieceById.get(side.pieceId)!.total;
      const mm = ((start + (end - start) * fraction) % 1) * total;
      return tagged({ arc: total - mm < sameStationMm ? 0 : mm, node: -1 }, side.pieceId);
    };
    const plan =
      seam.sideATail?.length || seam.sideBTail?.length || sideA.walkBackward || sideB.walkBackward
        ? pairSeamChain(seam, seamSpacingMm)
        : undefined;
    const count = Math.ceil(Math.max(sideA.lengthMm, sideB.lengthMm) / seamSpacingMm);
    const a = plan
      ? plan.pairs.map(({ a }) => onSpan(a.side, a.fraction))
      : sampleSide(sideA, count, false, pieceById.get(sideA.pieceId)!.total).map((station) =>
          tagged(station, sideA.pieceId),
        );
    const b = plan
      ? plan.pairs.map(({ b }) => onSpan(b.side, b.fraction))
      : sampleSide(sideB, count, direction === 'reversed', pieceById.get(sideB.pieceId)!.total).map(
          (station) => tagged(station, sideB.pieceId),
        );
    const keepStation = (entry: (typeof a)[number]) => {
      const logical = pieceById.get(entry.pieceId)!;
      if (logical === physicalPieceById.get(entry.pieceId)) {
        stations.get(entry.pieceId)!.push(entry.station);
        return entry;
      }
      return physicalStation({
        pieceId: entry.pieceId,
        source: 'sewing',
        pointMm: pointOnCut(logical, entry.station.arc),
        spanIndex: 0,
        arcMm: entry.station.arc,
        spanArcMm: entry.station.arc,
      });
    };
    return {
      id,
      operation: operationNumber,
      a: a.map(keepStation),
      b: b.map(keepStation),
      chainMetrics: plan ? { lengthsM: plan.lengthsM, weightsM: plan.weightsM } : undefined,
      zipperArcsM:
        seam.zipper && plan
          ? plan.pairs.map(({ progress }) => [plan.lengthsM[0] * progress, plan.lengthsM[1] * progress])
          : undefined,
    };
  });

  const lastOperation = Math.max(0, ...fixture.seams.map(({ operationNumber }) => operationNumber));
  (fixture.authoredDarts ?? []).forEach(({ dart, left, right }, index) => {
    const count = Math.max(2, Math.ceil(distance(left[0]!, left.at(-1)!) / seamSpacingMm));
    const pairs =
      dart.kind === 'edge'
        ? Array.from(
            { length: count },
            (_, i) =>
              [
                dartMix(left[0]!, left[1]!, i / count),
                dartMix(right[0]!, right[1]!, i / count),
              ] as const,
          )
        : left.slice(1, -1).map((point, i) => [point, right[i + 1]!] as const);
    const needle = (pointMm: ShirtPoint) =>
      physicalStation({
        pieceId: dart.pieceId,
        pointMm,
        source: 'sewing',
        spanIndex: 0,
        arcMm: 0,
        spanArcMm: 0,
      });
    const separated = pairs.filter(([a, b]) => distance(a, b) > 0.1);
    stationPlan.push({
      id: dart.id,
      operation: lastOperation + (index + 1) * 10,
      a: separated.map(([point]) => needle(point)),
      b: separated.map(([, point]) => needle(point)),
      chainMetrics: undefined,
    });
  });

  const elasticStations = (fixture.authoredElastic ?? []).flatMap(({ operation, rows }) =>
    rows.map((row) => {
      const points = [
        row[0]!,
        ...row.slice(1).flatMap((point, index) => {
          const previous = row[index]!;
          const count = Math.ceil(distance(previous, point) / 14);
          return Array.from({ length: count }, (_, station) =>
            dartMix(previous, point, (station + 1) / count),
          );
        }),
      ];
      const stations = points.map((pointMm) =>
        physicalStation({
          pieceId: operation.pieceId,
          pointMm,
          source: 'sewing',
          spanIndex: 0,
          arcMm: 0,
          spanArcMm: 0,
        }),
      );
      return {
        stations,
        ratio: operation.ratio,
        strength:
          operation.kind === 'shirring' ? 2 : Math.min(60, Math.max(10, operation.widthMm * 2)),
      };
    }),
  );
  const panelFabrics: Record<string, { preset: string; grainDegrees: number }> = {};
  const reinforcementZones: NonNullable<FashionCraftInput['reinforcementZones']>[number][] = [];
  for (const mark of fixture.authoredPatternMarks ?? []) {
    const { reinforcement: spec, pieceId } = mark;
    const material = mark.waistband && waistbandMaterial(mark.waistband.kind);
    if (material) {
      panelFabrics[pieceId] = {
        preset: material.preset,
        grainDegrees: shirtConstructionFeatures(fixture, pieceId)?.grain?.angleDeg ?? 90,
      };
    }
    if (mark.waistband && waistbandElastic(mark.waistband.kind)) {
      const row = markPath(fixture, mark);
      const path = pathOf(row, false);
      if (path) {
        const stationSpacingMm = 5 + (mark.waistband.puckers ?? 50) / 10;
        const count = Math.max(2, Math.ceil(path.total / stationSpacingMm));
        elasticStations.push({
          stations: resampled(path, count + 1).map((pointMm) =>
            physicalStation({
              pieceId,
              pointMm,
              source: 'sewing',
              spanIndex: 0,
              arcMm: 0,
              spanArcMm: 0,
            }),
          ),
          // Exposed stock already has its contracted length on the cut chart.
          ratio: mark.waistband.stock ? 1 : mark.waistband.ratio,
          strength: 55,
        });
      }
    }
    if (!spec) continue;
    const path = markPath(fixture, mark);
    const shape = reinforcementShape(fixture, pieceId, spec, path);
    const stiffness = reinforcementGain(spec);
    if (stiffness > 1)
      reinforcementZones.push({
        pieceId,
        outlineM: shape.map(({ x, y }) => [x * 0.001, y * 0.001] as Vec2),
        stiffness,
      });
    if (
      spec.kind !== 'Tape' ||
      ![
        'Stay tape',
        'Twill tape',
        'Clear elastic',
        'Elastic',
        'Fold-over elastic',
        'Piping cord',
        'Casing',
        'Drawcord',
      ].includes(spec.tape ?? '')
    )
      continue;
    const rim = pieceById.get(pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm);
    const center = reinforcementCenterline(spec, path, rim);
    if (center.length > 1)
      elasticStations.push({
        stations: center.map((pointMm) =>
          physicalStation({
            pieceId,
            pointMm,
            source: 'sewing',
            spanIndex: 0,
            arcMm: 0,
            spanArcMm: 0,
          }),
        ),
        ratio: spec.tape?.toLowerCase().includes('elastic') ? 1.15 : 1,
        strength: spec.tape?.toLowerCase().includes('elastic') ? 18 : 95,
      });
  }
  const cordStations = (fixture.authoredPatternMarks ?? []).flatMap(({ lacing }) => {
    if (!lacing) return [];
    const [a, b] = lacingRoutes(fixture, lacing);
    const bind = (pieceId: string, pointMm: ShirtPoint) =>
      physicalStation({
        pieceId,
        pointMm,
        source: 'sewing',
        spanIndex: 0,
        arcMm: 0,
        spanArcMm: 0,
      });
    const first = a.map((point) => bind(lacing.a.pieceId, point));
    const last = b.map((point) => bind(lacing.b.pieceId, point));
    return lacingRungs(lacing).map(([i, j]) => ({
      a: first[i]!,
      b: last[j]!,
      restM:
        Math.hypot(lacing.gapMm, (distance(a[i]!, a[j]!) + distance(b[i]!, b[j]!)) / 2) * 0.001,
    }));
  });
  const defaults = initialFashionCraftPlacements(fixture);
  const wrapLinkedCollar = useDefaultTorso && collarUnitIds.every((id) => {
    const placed = placements.find(({ pieceId }) => pieceId === id);
    return placed && samePlacement(placed, defaults.find(({ pieceId }) => pieceId === id));
  });
  const stageCollar =
    useDefaultTorso &&
    stageDefaultCollar &&
    defaultCollarOuterSeam(fixture) &&
    placements.length === defaults.length &&
    placements.every((placement) =>
      samePlacement(
        placement,
        defaults.find(({ pieceId }) => pieceId === placement.pieceId),
      ),
    );
  function collarRollMesh(pieceId: string): SewingLine[] {
    if (!authoredCollar) return [];
    const paths = authoredCollarRollMeshPaths(fixture, pieceId, authoredCollar);
    if (!paths.length) return [];
    const cut = physicalPieceById.get(pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm);
    return paths.map((path) => ({
      path: path.map((point) => ({ point, node: -1 })),
      cut: [...cut, cut[0]!],
      stitchOnly: true,
    }));
  }
  function zipperFoldLines(pieceId: string): SewingLine[] {
    const { folds, outline } = zipperConstruction.get(pieceId)!;
    if (!folds.length) return [];
    const cut = [...outline, outline[0]!];
    return folds.map((zipperFold) => ({
      path: zipperFold.path.map((point) => ({ point, node: -1 })),
      cut,
      zipperFold,
      pressed: true,
    }));
  }
  const clothFolds = savedClothFolds(fixture);
  const meshes = fixture.pieces.map((piece) => ({
    piece,
    ...meshPanel(
      physicalPieceById.get(piece.pieceId)!,
      stations.get(piece.pieceId)!,
      (fixture.authoredPins ?? []).filter(({ pieceId }) => pieceId === piece.pieceId),
      fixture.authoredHems?.get(piece.pieceId) ?? [],
      reduceInterior && piece.pieceId !== fineInteriorPieceId,
      signal,
      constructedYoke?.lines.get(piece.pieceId),
      interiorStations.get(piece.pieceId),
      [
        ...(allowanceLines.get(piece.pieceId) ?? []),
        ...collarRollMesh(piece.pieceId),
        ...zipperFoldLines(piece.pieceId),
        ...(hemLines.has(piece.pieceId) ? [hemLines.get(piece.pieceId)!] : []),
      ],
      clothFolds.filter(({ pieceId }) => pieceId === piece.pieceId),
    ),
  }));
  const count = meshes.reduce((sum, { flat }) => sum + flat.length, 0);
  const sourceMm = new Float64Array(count * 2);
  const world = new Float32Array(count * 4);
  const triangles: Triangle[] = [];
  const ranges: PanelRange[] = [];
  const pinnedVertices = new Set<number>();
  const hemCreases: Vec2[] = [];
  const pressedAllowanceCreases: Vec2[] = [];
  const fabricFoldCreases: NonNullable<FashionCraftOptions['fabricFoldCreases']>[number][] = [];
  let offset = 0;
  for (const {
    piece,
    flat,
    triangles: faces,
    pinNodes,
    folded,
    creases,
    pressedCreases,
    fabricFoldCreases: panelFolds,
  } of meshes) {
    for (const [a, b] of creases) hemCreases.push([offset + a, offset + b]);
    for (const crease of panelFolds)
      fabricFoldCreases.push({
        ...crease,
        edge: [offset + crease.edge[0], offset + crease.edge[1]],
        fixedVertex: offset + crease.fixedVertex,
      });
    for (const [a, b] of pressedCreases) pressedAllowanceCreases.push([offset + a, offset + b]);
    for (const vertex of pinNodes) pinnedVertices.add(offset + vertex);
    const placed = placements.find(({ pieceId }) => pieceId === piece.pieceId);
    if (!placed) throw new Error(`Missing placement for ${piece.pieceId}.`);
    signal?.throwIfAborted();
    const center = piece.sourceCenterMm;
    for (const [i, point] of flat.entries()) {
      const index = offset + i;
      const position = applyPlacement(folded.get(i) ?? point, center, placed);
      if (position.some((value) => !Number.isFinite(value)))
        throw new Error(`Non-finite placement for ${piece.pieceId}.`);
      world.set(position, index * 4);
      sourceMm.set([point[0] + center.x, point[1] + center.y], index * 2);
    }
    for (const [i, j, k] of faces) triangles.push([i + offset, j + offset, k + offset]);
    ranges.push({ pieceId: piece.pieceId, vertexOffset: offset, vertexCount: flat.length });
    offset += flat.length;
  }
  if (useDefaultTorso) {
    applyShirtTorsoStart(world, ranges, placements, defaults);
    bringShirtShouldersAndCollarCloser(world, ranges, placements, defaults, wrapLinkedCollar);
  }
  if (stageCollar) {
    // On the default M body, this rigid lift leaves clearance at the first collar join.
    // The native solver keeps the unsewn leaf out of contact until that operation starts.
    const { vertexOffset, vertexCount } = ranges.find(({ pieceId }) => pieceId === 'CLR_3')!;
    for (let vertex = vertexOffset; vertex < vertexOffset + vertexCount; vertex++) {
      world[vertex * 4 + 1]! += 0.065;
      world[vertex * 4 + 2]! += 0.026;
    }
  }
  for (const [index, { pieceId, vertexOffset, vertexCount }] of ranges.entries()) {
    const piece = pieceById.get(pieceId)!;
    const leftSleeve = fixture.gradedShirt ? pieceId === 'SL_L' : piece.block === 'SL_L_M';
    const rightSleeve = fixture.gradedShirt ? pieceId === 'SL_R' : piece.block === 'SL_R_M';
    const side = leftSleeve ? 'left' : rightSleeve ? 'right' : null;
    if (!side) continue;
    const placed = placements.find((placement) => placement.pieceId === pieceId)!;
    if (
      !samePlacement(
        placed,
        defaults.find((placement) => placement.pieceId === pieceId),
      )
    )
      continue;
    signal?.throwIfAborted();
    // A skipped underarm still provides the placement landmarks for the open sleeve.
    const joinsSleeve = ({ sideA, sideB }: ShirtSeam) => sideA.pieceId === pieceId && sideB.pieceId === pieceId;
    const underarm = (placementSeams ?? fixture.seams).find(joinsSleeve);
    if (!underarm) throw new Error(`Missing underarm seam for ${pieceId}.`);
    const front = side === 'left' ? 'FP_L' : 'FP_R';
    const frontId = fixture.pieces.find(({ block, pieceId }) => fixture.gradedShirt
      ? pieceId === front : block === front + '_M')?.pieceId;
    const joinsFrontCap = ({ sideA, sideB }: ShirtSeam) =>
      (sideA.pieceId === pieceId && sideB.pieceId === frontId) ||
      (sideB.pieceId === pieceId && sideA.pieceId === frontId);
    const frontJoin = (placementSeams ?? fixture.seams).find(joinsFrontCap);
    const frontCap = frontJoin && (frontJoin.sideA.pieceId === pieceId ? frontJoin.sideA : frontJoin.sideB);
    const capPoint = frontCap && frontCap.samples[Math.floor(frontCap.samples.length / 2)];
    const center = piece.sourceCenterMm;
    const hemPose = meshes[index]!.hemPose;
    const pressedPositionsMm = hemPose.size ? new Map(
      Array.from(hemPose, ([vertex, [x, y, z]]) => [vertex, [x + center.x, y + center.y, z] as const]),
    ) : undefined;
    const prewrap: SleevePrewrapInputV1 = {
      side,
      bodyPositionsM,
      bodyTriangles,
      materialPositionsMm: sourceMm,
      outlineMm: piece.contours[0].vertices.flatMap(({ pointMm }) => [pointMm.x, pointMm.y]),
      vertexOffset,
      vertexCount,
      underarmMm: [endpoints(underarm.sideA), endpoints(underarm.sideB)] as const,
      rigidRotationRowMajor: placed.rotationRowMajor,
      frontCapPointMm: capPoint && [capPoint.x, capPoint.y] as const,
    };
    let report = prewrapSleeveV1({ ...prewrap, pressedPositionsMm }, world);
    if (!report.applied && pressedPositionsMm) {
      // The unsewn sleeve needs clearance around the arm. Fold the hem after
      // assembly if the pressed pose will not fit through this starting position.
      report = prewrapSleeveV1(prewrap, world);
      if (report.applied) {
        const { flat, triangles, hemFoldSteps } = meshes[index]!;
        for (const crease of delayedHemCreases(flat, triangles, hemPose, hemFoldSteps))
          fabricFoldCreases.push({
            ...crease,
            edge: [vertexOffset + crease.edge[0], vertexOffset + crease.edge[1]],
            fixedVertex: vertexOffset + crease.fixedVertex,
          });
      }
    }
    if (!report.applied) {
      throw new Error(
        `The default ${pieceId} sleeve does not clear this Lekalo mannequin. Move the part to use a manual placement.`,
      );
    }
    if (fixture.gradedShirt && gradedSleeveClearanceM > 0) {
      // A wider sleeve may meet the back before assembly. Give it room along
      // the arm without changing its cut, shoulder stations or wrapping radius.
      const [x, y, z] = report.arm.directionM.map((direction) => direction * gradedSleeveClearanceM);
      for (let vertex = vertexOffset; vertex < vertexOffset + vertexCount; vertex++) {
        world[vertex * 4]! += x!;
        world[vertex * 4 + 1]! += y!;
        world[vertex * 4 + 2]! += z!;
      }
    }
  }

  for (const [index, { flat, triangles, zipperPose }] of meshes.entries()) {
    if (zipperPose.size) applyZipperFoldPose(world, ranges[index]!.vertexOffset, flat, triangles, zipperPose);
  }
  const offsetById = new Map(ranges.map(({ pieceId, vertexOffset }) => [pieceId, vertexOffset]));
  const vertexAt = (piece: string, station: Readonly<{ node: number }>) => {
    if (station.node < 0) throw new Error(`Missing mesh vertex for a seam on ${piece}.`);
    return offsetById.get(piece)! + station.node;
  };
  const heldWaistbands = new Set<string>();
  for (const { pieceId, waistband } of fixture.authoredPatternMarks ?? []) {
    if (!waistband?.stock?.spliceMm || heldWaistbands.has(pieceId)) continue;
    const piece = pieceById.get(pieceId);
    const range = ranges.find((item) => item.pieceId === pieceId);
    const attach = stationPlan.find(({ id }) => id === 'waistband:' + waistband.id + ':attach');
    const placement = placements.find((item) => item.pieceId === pieceId);
    if (!piece || !range || !attach || !placement ||
      !samePlacement(placement, defaults.find((item) => item.pieceId === pieceId))) continue;
    const waistPointsM = attach.a.map(({ pieceId, station }): Vec3 => {
      const i = vertexAt(pieceId, station) * 4;
      return [world[i]!, world[i + 1]!, world[i + 2]!];
    });
    if (startClosedWaistband({
      bodyPositionsM, bodyTriangles, waistPointsM, chartMm: sourceMm, worldM: world,
      vertexStart: range.vertexOffset, vertexCount: range.vertexCount,
      startX: piece.cameraMm.minX, startY: piece.cameraMm.minY,
      widthMm: waistband.widthMm, lengthMm: waistband.stock.workingMm,
    })) heldWaistbands.add(pieceId);
  }
  const casingAtFold = new Map<number, { band: string; raw: number }[]>();
  for (const { piece, casingEnds } of meshes) {
    const start = offsetById.get(piece.pieceId)!;
    for (const { band, fold, raw } of casingEnds) {
      const vertex = start + fold;
      const ends = casingAtFold.get(vertex) ?? [];
      if (ends.some((end) => end.band === band && end.raw === start + raw)) continue;
      ends.push({ band, raw: start + raw });
      casingAtFold.set(vertex, ends);
    }
  }

  const zippers = new Map(
    fixture.seams.flatMap(({ id, zipper }) => (zipper ? [[id, zipper] as const] : [])),
  );
  const proportionalSeams = new Set(fixture.seams.flatMap(({ id, proportional }) => proportional ? [id] : []));
  const zipperRails: FashionCraftZipRail[] = [];
  const seams = stationPlan.flatMap(({ id, operation, a, b, chainMetrics: metrics, zipperArcsM }) => {
    const keep: number[] = [];
    const pairs = a.flatMap((station, i): Vec2[] => {
      const first = vertexAt(station.pieceId, station.station);
      const second = vertexAt(b[i]!.pieceId, b[i]!.station);
      if (first === second) {
        // A shared corner is already one vertex in the cloth and needs no constraint.
        if (proportionalSeams.has(id)) return [];
        throw new Error(`Degenerate stitch pair on ${id}.`);
      }
      keep.push(i);
      return [[first, second]];
    });
    if (pairs.length < 2 && proportionalSeams.has(id)) throw new Error('Choose sewing paths with two distinct stitch pairs.');
    let chainMetrics = metrics;
    if (metrics && pairs.length !== a.length) {
      // Move the deleted constraint's measure to the nearest retained station.
      // The native solver requires the total to equal the mean of the chain lengths.
      const weightsM = keep.map(() => 0);
      let retained = 0;
      metrics.weightsM.forEach((weight, index) => {
        const next = keep[retained + 1];
        if (next !== undefined && Math.abs(next - index) < Math.abs(keep[retained]! - index)) retained++;
        weightsM[retained]! += weight;
      });
      chainMetrics = { ...metrics, weightsM };
    }
    const zipper = zippers.get(id);
    const casingJoins =
      pairs.length < 2 || id.startsWith('layer:')
        ? []
        : [pairs[0]!, pairs.at(-1)!].flatMap(([a, b], side) => {
            const first = casingAtFold.get(a);
            const second = casingAtFold.get(b);
            return (first ?? []).flatMap(({ band, raw: rawA }) =>
              (second ?? []).flatMap(({ band: other, raw: rawB }) =>
                band === other && rawA !== rawB
                  ? [
                      {
                        id: id + ':casing:' + side + ':' + band,
                        endpoint: side,
                        operation,
                        pairs: [
                          [a, b],
                          [rawA, rawB],
                        ] as Vec2[],
                      },
                    ]
                  : [],
              ),
            );
          });
    if (!zipper || pairs.length < 2)
      return [
        { id, operation, pairs, ...(chainMetrics ? { chainMetrics } : {}) },
        ...casingJoins.map(({ id, operation, pairs }) => ({ id, operation, pairs })),
      ];
    const rail = { id, operation, pairs, chainMetrics,
      arcs: zipperArcsM && keep.map((index) => zipperArcsM[index]!), group: zipper.group };
    const endpoints = casingJoins.map((join) => ({ ...join, group: zipper.group }));
    zipperRails.push(rail, ...endpoints);
    return [rail, ...endpoints].flatMap((run) => zipperRailSeams(run, zipper));
  });
  const casingStitches = meshes.flatMap(({ piece, casingStitches }) => {
    const pieceId = piece.pieceId;
    const operation = Math.max(
      0,
      ...fixture.seams.flatMap((seam) =>
        [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])].some(
          (side) => side.pieceId === pieceId,
        )
          ? [seam.operationNumber]
          : [],
      ),
    );
    const offset = offsetById.get(pieceId)!;
    return casingStitches.map(({ band, pairs }, index) => ({
      id: 'casing-lip:' + band + ':' + pieceId + ':' + index,
      operation: operation || lastOperation || 1,
      pairs: pairs.map(([a, b]): Vec2 => [offset + a, offset + b]),
    }));
  });
  // Finish turning the zipper returns once the structural seams have captured the garment.
  const zipperFinishingOperation = Math.max(lastOperation, 0, ...seams.map(({ operation }) => operation),
    ...casingStitches.map(({ operation }) => operation)) + 10;
  const zipperStitches = meshes.flatMap(({ piece, zipperStitches }) => {
    const offset = offsetById.get(piece.pieceId)!;
    return zipperStitches.map(({ id, pairs }) => ({
      id: `zipper-return:${piece.pieceId}:${id}`,
      operation: zipperFinishingOperation,
      pairs: pairs.map(([a, b]): Vec2 => [offset + a, offset + b]),
    }));
  });
  const elasticLines = elasticStations
    .map(({ stations, ratio, strength }) => ({
      vertices: stations
        .map(({ pieceId, station }) => vertexAt(pieceId, station))
        .filter((vertex, index, line) => index === 0 || vertex !== line[index - 1]),
      ratio,
      strength,
    }))
    .filter((line) => line.vertices.length > 1);
  const vertices = meshes.flatMap(({ piece, flat }) => {
    const start = offsetById.get(piece.pieceId)!;
    return flat.map(([x, y], i) => ({
      flat: [(x + piece.sourceCenterMm.x) * 0.001, (y + piece.sourceCenterMm.y) * 0.001] as Vec2,
      world: [
        world[(start + i) * 4]!,
        world[(start + i) * 4 + 1]!,
        world[(start + i) * 4 + 2]!,
      ] as Vec3,
    }));
  });
  const requestedClosure = simulation?.closureAfterOperation;
  const closureAfterOperation =
    requestedClosure === undefined
      ? undefined
      : Math.max(
          0,
          ...seams
            .filter(({ operation }) => operation <= requestedClosure)
            .map(({ operation }) => operation),
        );
  const hasPanelFabrics = Object.keys(panelFabrics).length > 0;
  const setup = simulation || hasPanelFabrics || heldWaistbands.size
    ? { ...simulation, closureAfterOperation, ...(hasPanelFabrics && { panelFabrics }),
        ...(heldWaistbands.size && { holdPanelsUntilFirstSeam: [
          ...new Set([...(simulation?.holdPanelsUntilFirstSeam ?? []), ...heldWaistbands]),
        ] }),
      }
    : undefined;
  const activeSewingOperations = new Set(seams.map(({ operation }) => operation));
  const options = stageCollar
    ? {
        ...setup,
        // A fully open rail remains interactive without scheduling a sewing stage.
        sewingFramesByOperation: Object.fromEntries(
          Object.entries(sleeveSewingFrames).filter(([operation]) =>
            activeSewingOperations.has(Number(operation)),
          ),
        ),
        stagePanelsUntilFirstSeam: ['CLR_3'],
        // Keep the facing near the neckline while the other leaf is sewn onto the shirt.
        holdPanelsUntilFirstSeam: [...(setup?.holdPanelsUntilFirstSeam ?? []), 'CLR_4'],
      }
    : wrapLinkedCollar
      ? { ...setup, holdPanelsUntilFirstSeam: [...(setup?.holdPanelsUntilFirstSeam ?? []), ...collarUnitIds] }
      : setup;
  const constructed = constructedYoke?.construction;
  // The standard cloth contact margin opens very narrow double turns.
  const narrowHemContact = Object.fromEntries(
    [...(fixture.authoredFinishes ?? [])].flatMap(([pieceId, edges]): [string, number][] => {
      const width = Math.min(...edges.flatMap(({ kind, foldIn3d, widthMm }) =>
        kind === 'double-hem' && foldIn3d ? [widthMm] : [],
      ));
      return width < 5
        ? [[pieceId, Math.min(0.0008, Math.max(0.0001, width * 0.00035))]]
        : [];
    }),
  );
  const hasNarrowHems = Object.keys(narrowHemContact).length > 0;
  const configured = constructed || zipperStitches.length
    ? {
        ...options,
        sewingFramesByOperation: {
          ...options?.sewingFramesByOperation,
          ...(constructed && { [constructed.operation]: 24, [constructed.facingOperation]: 18 }),
          ...(zipperStitches.length && { [zipperFinishingOperation]: 5 }),
        },
        ...(zipperStitches.length && {
          sewingApproachByOperation: {
            ...options?.sewingApproachByOperation,
            [zipperFinishingOperation]: [
              { frames: 3, stiffnessScale: 0.08 },
              { frames: 4, stiffnessScale: 0.26 },
              { frames: 4, stiffnessScale: 0.57 },
            ],
          },
        }),
      }
    : options;
  const pleat = fixture.backYokePleat;
  const zipperClothFolds = [...zipperConstruction].flatMap(([pieceId, { folds }]) =>
    folds.map(({ id }) => pieceId + ':' + id),
  );
  return {
    version: 1,
    ...(zipperClothFolds.length ? { zipperClothFolds } : {}),
    vertices,
    triangles,
    panels: ranges.map(({ pieceId, vertexOffset, vertexCount }) => ({
      id: pieceId,
      vertexStart: vertexOffset,
      vertexCount,
    })),
    ...(zipperRails.length ? { zipperRails } : {}),
    seams: [...seams, ...casingStitches, ...zipperStitches].map((seam) =>
      seam.id === pleat?.seamId && !yoke?.joints.has(seam.id)
        ? { ...seam, pairs: backYokePleatPairs(seam.pairs, vertices, pleat.notches) }
        : seam,
    ),
    ...(elasticLines.length ? { elasticLines } : {}),
    ...(reinforcementZones.length ? { reinforcementZones } : {}),
    ...(cordStations.length
      ? {
          cords: cordStations.map(({ a, b, restM }) => ({
            vertices: [vertexAt(a.pieceId, a.station), vertexAt(b.pieceId, b.station)] as Vec2,
            restM,
          })),
        }
      : {}),
    body: { vertices: unpackTriples(bodyPositionsM), triangles: unpackTriples(bodyTriangles) },
    ...(constructed && { yokeConstruction: constructed }),
    ...(configured || pinnedVertices.size || hemCreases.length || fabricFoldCreases.length || hasNarrowHems
      ? {
          options: {
            ...configured,
            ...(hasNarrowHems ? {
              drapeContactDistanceM: { ...narrowHemContact, ...simulation?.drapeContactDistanceM },
            } : {}),
            ...(pinnedVertices.size ? { pinnedVertices: [...pinnedVertices] } : {}),
            ...(hemCreases.length ? { hemCreases } : {}),
            ...(fabricFoldCreases.length ? { fabricFoldCreases } : {}),
            ...(pressedAllowanceCreases.length ? { pressedAllowanceCreases } : {}),
            ...(Object.keys(pressSeamShellSides).length ? { pressSeamShellSides } : {}),
          },
        }
      : {}),
  };
}
