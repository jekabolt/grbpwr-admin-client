import { outlineToleranceMm, stationWeldMm } from './mesh-station';
import { AssemblyError } from './assembly-error';
import type { MeshDetail } from './torso-placement';
import { panelCloth, type PanelCloth } from './panel-cloth';
import { reinforcementCenterline, reinforcementGain, reinforcementShape } from './reinforcement';
import { waistbandElastic, waistbandMaterial } from './waistband';
import { startClosedWaistband } from './fashioncraft-waistband-start';
import { pressEdgeCuts } from './sheet-press';
import { fromPieceFraction, markPath } from './pattern-marks';
import { guideTranslation, pairedFoldSpan } from './pre-fold-guides';
import { normalizedTurn } from './gpu-fit/pre-fold-start';
import { foldTurnDegrees, type SceneFoldLine } from './gpu-fit/fold-terms';
import { fullTurnBands, arcStops } from './gpu-fit/stack-bands';
import { sceneFabric, SELF_GAP, type SceneFabric } from './gpu-fit/gpu-fit-shared';
import {
  insertClothCreases,
  pleatClothFolds,
  resolveFoldAxis,
  savedClothFolds,
  splitClothEdge,
  type ClothFoldLine,
} from './cloth-fold';
import { lacingRoutes, lacingRungs } from './hardware';
import { zipIsClosedAt, zipperClosedRuns, type Zipper } from './zipper';
import { applyZipperFoldPose, zipperFoldConstruction, zipperFoldStitches } from './zipper-fold';
import type { FashionCraftPlacketForming } from './fashioncraft-placket-forming';
import { dartMix } from './darts';
import { appendHemStrips } from './hem-mesh';
import type { FashionCraftCollarForming } from './fashioncraft-collar-forming';
import { addSewingLine, type NeedleStation, type SewingLine } from './fashioncraft-sewing-line';
import { foldedJoints, seamSpacingMm } from './folded-seam';
import { unfoldShirtForFitting } from './cut-on-fold';
import type { FashionCraftArtworkFold, FashionCraftLateCloth } from './fashioncraft-finished-back';
import {
  allowancePressConflict,
  markedShellSide,
  pairShirtPatternSeam,
  stitchingStationRuns,
  usedFittingCut,
  useFittingNotches,
} from './fashioncraft-pattern-seams';
import { inheritedStitching } from './shirt-m-notch-migration';
import { allowancePressAngle } from './seam-pressing';
import {
  shirtConstructionFeatures,
  shirtStitchingContour,
  shirtUnverifiedStitchPieces,
} from './sewing';
import type { SewingPathStation } from './pair-sewing-paths';
import type { ShirtHemStrip } from './edge-finishing';
import { pairSeamChain } from './seam-chain';
import type { Cdt2dEdge, Cdt2dPoint, Cdt2dTriangle } from 'cdt2d';
import { triangulatePanel } from './panel-triangulation';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { DxfGarmentExplicitPiecePlacementV1 } from 'lib/cloth/domain/dxf-garment-assembly-explicit-placement-stage-v1';
import {
  prewrapSleeveV1,
  type SleevePrewrapInputV1,
} from 'components/managers/lekalo/vendor/lib/cloth/domain/sleeve-prewrap-v1';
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
import { placeSheetGarment } from './sheet-sleeves';
import { turnSheetBands } from './sheet-band-start';
import { layPanels, moveWrappedPanel, samePlacement } from './torso-placement';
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
  fabricFoldCreases?: readonly Readonly<{
    edge: Vec2;
    angleDegrees: number;
    fixedVertex: number;
    foldStep: number;
  }>[];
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

export type FashionCraftZipRail = FashionCraftSeam &
  Readonly<{
    group: string;
    arcs?: readonly Vec2[];
    endpoint?: number;
  }>;

/** Mesh step (mm) in the band of a before-sewing fold, and how far past the band it reaches; 0 keeps
 * the garment lattice. */
export const FOLD_BAND_MESH_MM = 5;
/** Half-width of the fine mesh along the line. Collar on the roll stitch: ±25 mm is the narrowest that lets it
 * fall. ±20 leaves the edge 9 mm up and the front ends flared, ±15 and ±10 leave it standing; ±20 saves only 1 s
 * of Play. */
const FOLD_BAND_MESH_HALF_MM = 25;
type FoldMeshBand = Readonly<{
  path: readonly ShirtPoint[];
  halfMm: number;
  stepMm: number;
  aligned?: boolean;
  singleTurn?: boolean;
  stops?: readonly number[];
}>;

export type FashionCraftInput = Readonly<{
  version: 1;
  vertices: readonly Readonly<{ flat: Vec2; world: Vec3 }>[];
  triangles: readonly Triangle[];
  panels: readonly Readonly<
    PanelCloth & {
      id: string;
      vertexStart: number;
      vertexCount: number;
      material?: string;
      sourcePieceId?: string;
      meshDetail?: MeshDetail;
    }
  >[];
  seams: readonly FashionCraftSeam[];
  zipperRails?: readonly FashionCraftZipRail[];
  /** Explicit relative levels in the editor. Only listed panels have a chosen order. */
  layerLevels?: Readonly<Record<string, number>>;
  ironPresses?: ShirtFixture['layerPresses'];
  pieceHolds?: ShirtFixture['pieceHolds'];
  /** Folds set before sewing; the browser fit puts them on its bend terms (gpu-fit/fold-terms). */
  foldLines?: readonly SceneFoldLine[];
  /** The fabric's thickness and friction on the body, for the browser fit (gpu-fit). */
  fabric?: SceneFabric;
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
      if (
        first === undefined ||
        second === undefined ||
        first === second ||
        (previous && first === previous[0] && second === previous[1])
      ) {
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
    : zipIsClosedAt(zip, rail.endpoint)
      ? [{ from: 0, to: rail.pairs.length, metrics: undefined }]
      : [];
}

export function zipperRailSeams(rail: FashionCraftZipRail, zip: Zipper) {
  return zipperRailRuns(rail, zip).map(
    ({ from, to, metrics }, index): FashionCraftSeam => ({
      id: index === 0 ? rail.id : rail.id + ':zip:' + index,
      operation: rail.operation,
      pairs: rail.pairs.slice(from, to),
      ...(metrics ? { chainMetrics: metrics } : {}),
    }),
  );
}

// Sampling of the native cut tolerates sub-millimetre DXF subdivisions, while seam stations
// selected from the exact authored spans remain explicitly represented in the triangle mesh.
const outlineSpacingMm = 25;
const sameStationMm = 1e-6;
export { stationWeldMm };
const generatedBoundaryToleranceMm = 1 / OFFSET_SCALE;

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

type Station = { arc: number; node: number };

function sampleSide(side: ShirtSide, count: number, reverse: boolean, total: number) {
  const [start, end] = side.range;
  return Array.from({ length: count + 1 }, (_, index): Station => {
    const t = (reverse ? count - index : index) / count;
    const mm = ((start + (end - start) * t) % 1) * total;
    return { arc: total - mm < sameStationMm ? 0 : mm, node: -1 };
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
      const snapped =
        along < cornerTolerance ? 0 : length - along < cornerTolerance ? length : along;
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
      (
        [
          [u, v, w],
          [v, w, u],
          [w, u, v],
        ] as const
      ).filter(([i, j]) => (i === a && j === b) || (i === b && j === a)),
    );
    if (incident.length !== 2)
      throw new AssemblyError('hem', 'The hem needs two attached cloth faces at its fold line.');
    const [u, v, left] = incident[0]!;
    const right = incident[1]![2];
    const start = xyz(u);
    const axis = xyz(v).sub(start).normalize();
    const leftNormal = axis.clone().cross(xyz(left).sub(start)).normalize();
    const rightNormal = xyz(right).sub(start).cross(axis).normalize();
    const angle = Math.atan2(
      leftNormal.clone().cross(rightNormal).dot(axis),
      leftNormal.dot(rightNormal),
    );
    const angleDegrees = (angle * 180) / Math.PI;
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
  denseBands: readonly FoldMeshBand[] = [],
  edgePresses: ShirtFixture['layerPresses'] = [],
) {
  const points = piece.contours[0].vertices.map(({ pointMm, normalizedArc }) => ({
    point: pointMm,
    arc: normalizedArc * piece.total,
  }));
  for (const { sewing } of hems) {
    for (const endpoint of sewing) {
      const station = boundaryStation(piece, endpoint, generatedBoundaryToleranceMm);
      if (station.gap > generatedBoundaryToleranceMm)
        throw new AssemblyError('hem', 'A 3D hem endpoint must be on the outline.', {
          target: { pieceId: piece.pieceId },
        });
      stations.push({ arc: station.arc, node: -1 });
    }
  }
  for (const { point } of sewingLine?.knifePleat?.boundary ?? []) {
    const nearest = boundaryStation(piece, point);
    if (nearest.gap > 1e-5)
      throw new AssemblyError('pleat', 'The fold does not match the cut outline.', {
        target: { pieceId: piece.pieceId },
      });
    stations.push({ arc: nearest.arc, node: -1 });
  }
  const first = points[0]!;
  const stationGroups: { arc: number; stations: Station[] }[] = [{ arc: 0, stations: [] }];
  for (const station of stations.sort((a, b) => a.arc - b.arc)) {
    const last = stationGroups.at(-1)!;
    if (station.arc - last.arc < stationWeldMm) last.stations.push(station);
    else stationGroups.push({ arc: station.arc, stations: [station] });
  }
  // the outline is a ring: a station just short of its end is the station at its start
  const closing = stationGroups.at(-1)!;
  if (stationGroups.length > 1 && piece.total - closing.arc < stationWeldMm) {
    stationGroups[0]!.stations.push(...closing.stations);
    stationGroups.pop();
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
  const segments = denseBands.flatMap(({ path, stops }) => {
    if (!stops) return [];
    const start = path[0]!,
      end = path.at(-1)!,
      span = distance(start, end);
    if (!span) return [];
    const signed = (v: ShirtPoint) =>
      ((v.y - start.y) * (end.x - start.x) - (v.x - start.x) * (end.y - start.y)) / span;
    return [{ signed, stops }];
  });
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
      for (let step = 0; step < steps; step++) {
        const p = mix(a, b, step / steps);
        boundary.push(p);
        if (!segments.length && !edgePresses.length) continue;
        // Cut the boundary before assigning the next stitch index. Retain
        // existing seam vertices when a tangent falls within weld distance.
        const q = mix(a, b, (step + 1) / steps),
          length = distance(p, q);
        const cuts: number[] = [];
        for (const { signed, stops } of segments) {
          const h = signed(p),
            k = signed(q);
          if (h === k) continue;
          for (const d of stops) {
            const u = (d - h) / (k - h);
            if (u > 0 && u < 1) cuts.push(u);
          }
        }
        // Keep the fold tangents at their exact stations even when an
        // iron sample lands within welding distance on the same edge.
        if (edgePresses.length) {
          const samples = pressEdgeCuts(piece, p, q, edgePresses);
          for (const u of samples) {
            if (!(u > 0 && u < 1)) throw Error('Invalid iron station on ' + piece.pieceId);
            if (!cuts.some((v) => Math.abs(u - v) * length < stationWeldMm)) cuts.push(u);
          }
        }
        let last = 0;
        for (const u of cuts.sort((x, y) => x - y)) {
          if ((u - last) * length < stationWeldMm || (1 - u) * length < stationWeldMm) continue;
          boundary.push(mix(p, q, u));
          last = u;
        }
      }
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
  // Bands of fine mesh along fold lines. All bands are cleared first and share one lattice (anchored at the
  // origin, so overlapping bands give the same points); the nodes on every line go in last, so a later band
  // cannot drop an earlier line's nodes and no lattice point sits next to any line.
  const local = (points: readonly ShirtPoint[]) =>
    points.map(({ x, y }) => ({ x: x - origin.x, y: y - origin.y }));
  const ring = materialBoundary.map(([x, y]) => ({ x, y }));
  const stitches = allowanceLines.map((line) => local(line.path.map(({ point }) => point)));
  const bands = denseBands.map((band) => ({ ...band, path: local(band.path) }));
  const fixedPoints = local(needleStations.map(({ point }) => point));
  const clearOf = (p: ShirtPoint, step: number) =>
    inside(p, ring) &&
    distanceToPolyline(p, ring, true) > 0.6 * step &&
    fixedPoints.every((q) => distance(p, q) >= 0.45 * step) &&
    stitches.every((line) => line.length < 2 || distanceToPolyline(p, line, false) > 0.4 * step);
  for (let i = flat.length - 1; i >= materialBoundary.length; i--) {
    const [x, y] = flat[i]!;
    if (
      bands.some(
        (band) => distanceToPolyline({ x, y }, band.path, false) < band.halfMm + band.stepMm,
      )
    )
      flat.splice(i, 1);
  }
  const lattice = new Set<string>();
  for (const band of bands) {
    const { path, stepMm: step } = band;
    if (band.aligned || band.stops) continue;
    const reach = band.halfMm + step;
    const xs = path.map(({ x }) => x),
      ys = path.map(({ y }) => y);
    const rowHeight = (step * Math.sqrt(3)) / 2;
    for (
      let row = Math.floor((Math.min(...ys) - reach) / rowHeight);
      row * rowHeight <= Math.max(...ys) + reach;
      row++
    ) {
      const y = row * rowHeight,
        shift = Math.abs(row) % 2 ? step / 2 : 0;
      for (
        let col = Math.floor((Math.min(...xs) - reach) / step);
        col * step <= Math.max(...xs) + reach;
        col++
      ) {
        const p = { x: col * step + shift, y };
        const key = `${step}:${row}:${col}`;
        if (
          !lattice.has(key) &&
          distanceToPolyline(p, path, false) <= band.halfMm &&
          bands.every((other) => distanceToPolyline(p, other.path, false) > 0.45 * other.stepMm) &&
          clearOf(p, step)
        ) {
          lattice.add(key);
          flat.push([p.x, p.y]);
        }
      }
    }
  }
  // nodes right on each line, a step apart, so the mesh has edges along the fold and the fold no triangle across
  // A tapered return has two distinct axes all the way to their common
  // endpoint. Merging them for a whole mesh cell changes the opening
  // abruptly. Only weld at the pattern join tolerance across these axes.
  const joinMm = 0.1;
  const onLines: { point: ShirtPoint; path: readonly ShirtPoint[] }[] = [];
  const foldRows: { points: ShirtPoint[]; step: number; half: number }[] = [];
  for (const { path, stepMm: step, aligned, halfMm, singleTurn, stops } of bands) {
    // Sample all tangents along the same stations. A staggered grid can
    // connect both wings directly across a narrow turn.
    if (stops) {
      const a = path[0]!,
        b = path.at(-1)!,
        length = distance(a, b);
      if (!length) continue;
      const n = Math.max(1, Math.round(length / step));
      const offsets = [...stops, stops[0]! - step, stops.at(-1)! + step];
      for (const d of offsets) {
        for (let i = 0; i <= n; i++) {
          const q = mix(a, b, i / n);
          const p = { x: q.x - (d * (b.y - a.y)) / length, y: q.y + (d * (b.x - a.x)) / length };
          if (!clearOf(p, step) || onLines.some((v) => distance(v.point, p) < stationWeldMm))
            continue;
          onLines.push({ point: p, path });
          flat.push([p.x, p.y]);
        }
      }
      continue;
    }
    const shared = new Set<readonly ShirtPoint[]>(
      bands
        .filter(
          (other) =>
            singleTurn &&
            other.singleTurn &&
            other.path !== path &&
            path.length &&
            other.path.length &&
            [path[0]!, path.at(-1)!].some((a) =>
              [other.path[0]!, other.path.at(-1)!].some((b) => distance(a, b) < joinMm),
            ),
        )
        .map((b) => b.path),
    );
    const points: ShirtPoint[] = [];
    if (aligned) foldRows.push({ points, step, half: halfMm });
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!,
        length = Math.hypot(b.x - a.x, b.y - a.y);
      for (let k = i === 1 ? 0 : 1, n = Math.max(1, Math.round(length / step)); k <= n; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
        // where two lines meet, one node
        if (
          !clearOf(p, step) ||
          onLines.some((q) => distance(q.point, p) < (shared.has(q.path) ? joinMm : 0.45 * step))
        )
          continue;
        onLines.push({ point: p, path });
        points.push(p);
        flat.push([p.x, p.y]);
      }
    }
  }
  // With paired plies a world-aligned lattice puts different triangles on
  // opposite sides of the very same bend. Sample both from its local normal.
  for (const { points, step, half } of foldRows) {
    for (const [i, p] of points.entries()) {
      const a = points[i - 1] ?? p,
        b = points[i + 1] ?? p;
      const length = distance(a, b);
      if (!length) continue;
      for (let row = step; row <= half; row += step) {
        for (const d of [-row, row]) {
          const x = p.x - (d * (b.y - a.y)) / length,
            y = p.y + (d * (b.x - a.x)) / length;
          if (
            !clearOf({ x, y }, step) ||
            flat.some(([u, v]) => Math.hypot(u - x, v - y) < 0.45 * step)
          )
            continue;
          flat.push([x, y]);
        }
      }
    }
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
    return [
      {
        id: zipperFold.id,
        pairs: stitches.map(([front, back]): Vec2 => [nodeAt(front), nodeAt(back)]),
      },
    ];
  });
  const outlineEdges = [...edges];
  const sewing = [sewingLine, ...allowanceLines].flatMap((line) =>
    line
      ? [
          {
            ...addSewingLine(line, flat, edges, origin),
            pressed: line.pressed,
            zipper: Boolean(line.zipperFold),
            allowancePress: line.allowancePress,
          },
        ]
      : [],
  );
  const foldLines = clothFolds.map((line) => {
    const axis = resolveFoldAxis(line.path, boundary);
    if (!axis)
      throw new AssemblyError(
        'fold',
        'Review the saved fold on ' + piece.pieceId + '. Its line must cross the cut outline.',
        { target: { pieceId: piece.pieceId, markId: line.id } },
      );
    return { ...line, path: axis.path };
  });
  const previousVertexCount = flat.length;
  const foldRuns = insertClothCreases(flat, edges, foldLines, origin);
  for (const { points, scope } of pins) {
    if (!scope) continue;
    const ring = points.slice(0, -1);
    for (let i = previousVertexCount; i < flat.length; i++) {
      const [x, y] = flat[i]!;
      if (scope === 'piece' || inside({ x: x + origin.x, y: y + origin.y }, ring)) pinNodes.add(i);
    }
  }
  const stripOffset = flat.length;
  const stripVertices = hems.length ? flat.slice() : flat;
  const stripTriangles: Cdt2dTriangle[] = [];
  const stripBoundary = (
    hems.length && foldRuns.length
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
  const triangles = triangulatePanel(flat, edges, {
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
        throw new AssemblyError('piece-mesh', `Degenerate cloth triangle on ${piece.pieceId}.`, {
          target: { pieceId: piece.pieceId },
        });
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
    throw new AssemblyError(
      'piece-mesh',
      `Cloth triangles do not cover the cut outline on ${piece.pieceId}.`,
      { target: { pieceId: piece.pieceId } },
    );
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
      for (const [a, b] of foldRuns.length
        ? lineEdges.flatMap((edge) => splitClothEdge(flat, edge))
        : lineEdges) {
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
      for (const [u, v, opposite] of [
        [a, b, c],
        [b, c, a],
        [c, a, b],
      ] as const) {
        const key = edgeKey(u, v);
        const attached = uses.get(key) ?? [];
        attached.push(opposite);
        uses.set(key, attached);
      }
    }
    const claimed = new Map<string, number>();
    for (const [index, run] of foldRuns.entries()) {
      const { fold } = foldLines[index]!;
      const angleDegrees =
        fold.toward === 'inside' ? foldTurnDegrees(fold.angle) : -foldTurnDegrees(fold.angle);
      const previous = fabricFoldCreases.length;
      for (const [a, b] of run) {
        const key = edgeKey(a, b);
        const attached = uses.get(key);
        if (attached?.length !== 2) continue;
        if (claimed.has(key))
          throw new AssemblyError(
            'fold',
            'Review the saved folds on ' + piece.pieceId + '. Two folds share the same line.',
            { target: { pieceId: piece.pieceId, markId: foldLines[index]!.id } },
          );
        claimed.set(key, angleDegrees);
        const fixedVertex = attached.find(
          (node) => cross(flat[a]!, flat[b]!, flat[node]!) * fold.side < 0,
        );
        if (fixedVertex === undefined)
          throw new AssemblyError(
            'fold',
            'The saved fold has no stationary side on ' + piece.pieceId + '.',
            { target: { pieceId: piece.pieceId, markId: foldLines[index]!.id } },
          );
        fabricFoldCreases.push({ edge: [a, b], angleDegrees, fixedVertex, foldStep: index });
      }
      if (previous === fabricFoldCreases.length)
        throw new AssemblyError(
          'fold',
          'Review the saved fold on ' + piece.pieceId + '. It has no internal mesh edges.',
          { target: { pieceId: piece.pieceId, markId: foldLines[index]!.id } },
        );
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
            throw new AssemblyError(
              'fold',
              'Review the fold and allowance press on ' +
                piece.pieceId +
                '. They share a stitch line.',
              { target: { pieceId: piece.pieceId } },
            );
          continue;
        }
        const fixedVertex = attached.find(
          (node) => cross(flat[a]!, flat[b]!, flat[node]!) * shellSide > 0,
        );
        if (fixedVertex === undefined) continue;
        claimed.set(key, angleDegrees);
        fabricFoldCreases.push({ edge: [a, b], angleDegrees, fixedVertex, foldStep: 0 });
      }
    }
  }
  return {
    flat,
    triangles,
    pinNodes,
    folded,
    creases,
    pressedCreases,
    casingEnds,
    casingStitches,
    zipperPose,
    zipperStitches,
    fabricFoldCreases,
    hemPose,
    hemFoldSteps,
  };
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
    placementSeams,
    onSewingLine = false,
    refinePressEdges = false,
  }: {
    useDefaultTorso?: boolean;
    stageDefaultCollar?: boolean;
    gradedSleeveClearanceM?: number;
    placementSeams?: readonly ShirtSeam[];
    reduceInterior?: boolean;
    fineInteriorPieceId?: string;
    signal?: AbortSignal;
    simulation?: FashionCraftOptions;
    /** Each piece ends on its sewing line: no seam allowance or hem is meshed, turned or pressed. */
    onSewingLine?: boolean;
    refinePressEdges?: boolean;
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
    throw new AssemblyError('mannequin', 'Lekalo mannequin geometry is unavailable.');

  const unverified = new Set(
    fixture.seams
      .filter(({ stitchOn }) => stitchOn !== 'cut')
      .flatMap((seam) => shirtUnverifiedStitchPieces(fixture, seam)),
  );
  if (unverified.size) {
    const names = [...unverified].map((id) => fixture.pieceDisplayNames.get(id) ?? id).join(', ');
    throw new AssemblyError(
      'seam',
      `Verify the stitch line for ${names} before fitting. The DXF stitch contour is ambiguous or incomplete.`,
      { target: { pieceId: [...unverified][0], pieceIds: [...unverified] } },
    );
  }
  fixture = unfoldShirtForFitting(fixture);
  for (const seam of fixture.seams) {
    if (onSewingLine || !seam.allowancePress) continue;
    const conflict = allowancePressConflict(fixture, seam, seam.allowancePress);
    if (conflict)
      throw new AssemblyError(
        'fold',
        'Review allowance press on #' +
          seam.operationNumber +
          ' ' +
          seam.name +
          ' and #' +
          conflict.operationNumber +
          ' ' +
          conflict.name +
          '. They share the same strip.',
        { target: { seamId: seam.id } },
      );
  }
  const pieceById = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
  const zipperConstruction = new Map(
    fixture.pieces.map((piece) => {
      // sewn on the sewing line: the piece ends there, no seam allowance or hem hangs past it
      const netCut = onSewingLine ? shirtStitchingContour(fixture, piece.pieceId) : undefined;
      const authoredCut = netCut ?? usedFittingCut(fixture, piece.pieceId);
      const outline = authoredCut ?? piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      return [
        piece.pieceId,
        {
          ...zipperFoldConstruction(fixture, piece.pieceId, outline),
          outlineSeed: outline,
          authoredCut,
        },
      ] as const;
    }),
  );
  const physicalPieceById = new Map(
    fixture.pieces.map((piece) => {
      const { outline, outlineSeed, authoredCut } = zipperConstruction.get(piece.pieceId)!;
      return [
        piece.pieceId,
        authoredCut || outline !== outlineSeed ? physicalCut(piece, outline) : piece,
      ] as const;
    }),
  );
  const stations = new Map(fixture.pieces.map(({ pieceId }) => [pieceId, [] as Station[]]));
  const interiorStations = new Map(
    fixture.pieces.map(({ pieceId }) => [pieceId, [] as NeedleStation[]]),
  );
  function physicalStation({ pieceId, pointMm, source }: SewingPathStation) {
    const piece = physicalPieceById.get(pieceId)!;
    // Keep sewing endpoints on the boundary after Clipper's grid rounding.
    // Reuse a nearby corner rather than creating a sliver at the same endpoint.
    const generated = piece !== pieceById.get(pieceId);
    const boundaryTolerance = fixture.allowanceProfiles?.has(pieceId)
      ? 0.002
      : generated
        ? generatedBoundaryToleranceMm
        : 1e-5;
    const edge = boundaryStation(piece, pointMm, generated ? boundaryTolerance : 0);
    const zipperAddsAllowance = zipperConstruction.get(pieceId)!.folds.length > 0;
    if (edge.gap < boundaryTolerance || (source === 'cut' && !zipperAddsAllowance)) {
      if (edge.gap > 0.02)
        throw new AssemblyError('seam', 'The saved seam span no longer follows its cut.', {
          target: { pieceId },
        });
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
  const turns = savedClothFolds(fixture);
  const joins = foldedJoints(fixture, turns, seamSpacingMm);
  const allowanceLines = new Map<string, SewingLine[]>();
  const pressSeamShellSides: Record<string, readonly [ShellSide, ShellSide]> = {};
  function captureAllowance(
    stations: readonly SewingPathStation[],
    stitchOnly: boolean,
    angleDegrees?: number,
  ) {
    const owner = stations[0]?.pieceId;
    if (
      !owner ||
      stations.length < 2 ||
      stations.some(({ pieceId, source }) => pieceId !== owner || source !== 'sewing')
    )
      return;
    const cut = physicalPieceById.get(owner)!.contours[0].vertices.map(({ pointMm }) => pointMm);
    const shellSide =
      angleDegrees === undefined ? undefined : markedShellSide(fixture, stations, cut);
    if (angleDegrees !== undefined && !shellSide) return;
    const line: SewingLine = {
      allowancePress:
        shellSide && angleDegrees !== undefined ? { shellSide, angleDegrees } : undefined,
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
    const press =
      !onSewingLine && !seam.zipper && seam.stitchOn !== 'cut' ? seam.allowancePress : undefined;
    const pressAllowances = (a: readonly SewingPathStation[], b: readonly SewingPathStation[]) => {
      if (!press) return;
      for (const [side, stations] of [
        ['a', a],
        ['b', b],
      ] as const) {
        for (const run of stitchingStationRuns(stations)) {
          captureAllowance(run, true, allowancePressAngle(press, side));
        }
      }
    };
    const joint = joins.get(id);
    if (joint) {
      const pathStation = (station: NeedleStation, pieceId: string): SewingPathStation => ({
        pieceId,
        pointMm: station.point,
        source: 'sewing',
        arcMm: 0,
        spanArcMm: 0,
        spanIndex: 0,
      });
      if (press)
        pressAllowances(
          joint.pairs.map(({ a }) => pathStation(a, sideA.pieceId)),
          joint.pairs.map(({ b }) => pathStation(b, sideB.pieceId)),
        );
      const pin = (station: NeedleStation, pieceId: string) =>
        physicalStation(pathStation(station, pieceId));
      return {
        id,
        operation: operationNumber,
        a: joint.pairs.map(({ a }) => pin(a, sideA.pieceId)),
        b: joint.pairs.map(({ b }) => pin(b, sideB.pieceId)),
        chainMetrics: joint.chainMetrics,
      };
    }
    const spans = [sideA, ...(seam.sideATail ?? []), sideB, ...(seam.sideBTail ?? [])];
    const generated = spans.some(
      ({ pieceId }) => pieceById.get(pieceId) !== physicalPieceById.get(pieceId),
    );
    const inherited = inheritedStitching(fixture, seam);
    const usesSewingLine =
      seam.stitchOn === 'sewing' ||
      (!seam.stitchOn &&
        spans.some(
          ({ pieceId }) =>
            fixture.allowanceProfiles?.has(pieceId) || shirtStitchingContour(fixture, pieceId),
        ));
    if (
      inherited ||
      seam.proportional ||
      (seam.notchSections && seam.stitchOn !== 'cut') ||
      usesSewingLine ||
      (seam.stitchOn === 'cut' && generated) ||
      press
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
        const finerSpacing = Math.min(
          seamSpacingMm,
          Math.max(...pattern.chainMetrics.lengthsM) * 250,
        );
        pattern = pairShirtPatternSeam(
          fixture,
          seam,
          finerSpacing,
          seam.stitchOn ?? 'sewing',
          useNotches,
        );
      }
      if (pattern.status === 'ambiguous' && useNotches && pattern.code.startsWith('notch-')) {
        // The cut keeps its notches and the seam check lists them as unpaired.
        // The fitting sews such a seam end to end, as the size comparison does.
        pattern = pairShirtPatternSeam(
          fixture,
          seam,
          seamSpacingMm,
          seam.stitchOn ?? 'sewing',
          false,
        );
      }
      if (pattern.status === 'ambiguous')
        throw new AssemblyError('seam', `${seam.name}. ${pattern.message}`, {
          code: pattern.code,
          target: { seamId: seam.id },
        });
      const sideA = pattern.pairs.map(({ a }) => a);
      const sideB = pattern.pairs.map(({ b }) => b);
      if (press) pressAllowances(sideA, sideB);
      else if (!onSewingLine && inherited?.finish) {
        const stitchOnly = inherited.finish === 'stitch';
        captureAllowance(sideA, stitchOnly);
        captureAllowance(sideB, stitchOnly);
      }
      if (simulation?.pressSeams?.[id] && (inherited || usesSewingLine)) {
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
          ? plan.pairs.map(({ progress }) => [
              plan.lengthsM[0] * progress,
              plan.lengthsM[1] * progress,
            ])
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
  const layout = fixture.panelLayout;
  const stage = layout?.stage;
  const linked = stage?.linked;
  const wrapLinked =
    useDefaultTorso &&
    linked?.length &&
    linked.every((id) => {
      const placed = placements.find(({ pieceId }) => pieceId === id);
      return (
        placed &&
        samePlacement(
          placed,
          defaults.find(({ pieceId }) => pieceId === id),
        )
      );
    });
  const stagePair =
    useDefaultTorso &&
    stageDefaultCollar &&
    stage &&
    fixture.seams.some(
      ({ id, sideA, sideB }) =>
        id === stage.seam && sideA.pieceId === stage.first && sideB.pieceId === stage.second,
    ) &&
    [stage.first, stage.second].every((id) => {
      const placed = placements.find(({ pieceId }) => pieceId === id);
      return (
        placed &&
        samePlacement(
          placed,
          defaults.find(({ pieceId }) => pieceId === id),
        )
      );
    });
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
  const savedFolds = [
    ...turns,
    ...fixture.pieces.flatMap(({ pieceId }) =>
      pleatClothFolds(pieceId, shirtConstructionFeatures(fixture, pieceId)?.internal ?? []),
    ),
  ];
  const clothFolds = savedFolds.filter(({ fold }) => !fold.beforeSewing);
  // A fold set before sewing stays on the flat mesh: the fit gives its band a rest angle instead.
  const foldLines: SceneFoldLine[] = savedFolds.flatMap(
    ({ id, pieceId, path, fold }): SceneFoldLine[] => {
      if (!fold.beforeSewing || path.length < 2) return [];
      const turn = normalizedTurn(fold);
      const plies =
        fold.preFold && fold.innerLayer
          ? [pieceId, fold.innerLayer.pieceId]
          : !fold.preFold && stage && (pieceId === stage.first || pieceId === stage.second)
            ? [pieceId, pieceId === stage.first ? stage.second : stage.first]
            : [pieceId];
      let innerOffset: Vec2 | undefined;
      if (fold.preFold && fold.innerLayer) {
        const layer = fold.innerLayer;
        const piece = fixture.pieces.find((p) => p.pieceId === layer.pieceId);
        if (!piece || pieceId === layer.pieceId || !physicalPieceById.has(layer.pieceId))
          throw new AssemblyError('fold', 'missing fold layer', {
            target: { pieceId, markId: id },
          });
        const delta = guideTranslation(
          path,
          layer.points.map((p) => fromPieceFraction(piece, p)),
        );
        if (!delta)
          throw new AssemblyError('fold', 'fold lines differ', { target: { pieceId, markId: id } });
        innerOffset = [delta.x / 1000, delta.y / 1000];
      }
      const span =
        fold.preFold && fold.innerLayer
          ? pairedFoldSpan(
              path,
              physicalPieceById.get(pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm),
            )
          : path;
      return [
        {
          id,
          panels: plies,
          ...(innerOffset ? { innerOffset } : {}),
          path: span.map(({ x, y }) => [x * 0.001, y * 0.001] as const),
          side: fold.side,
          toward: turn.toward,
          angle: turn.angle,
          pressed: fold.pressed ?? false,
          ...(fold.taper ? { taper: fold.taper } : {}),
          ...(fold.taperFloor ? { taperFloor: fold.taperFloor } : {}),
          ...(fold.preFold ? { preFold: true } : {}),
          ...(fold.pressWeight !== undefined ? { pressWeight: fold.pressWeight } : {}),
        },
      ];
    },
  );
  // A fine mesh along a before-sewing fold, on every ply that folds with it, shifted by the ply's place.
  function foldMeshBands(pieceId: string): FoldMeshBand[] {
    if (!FOLD_BAND_MESH_MM) return [];
    const corner = (id: string) => {
      const points =
        physicalPieceById.get(id)?.contours[0].vertices.map(({ pointMm }) => pointMm) ?? [];
      return { x: Math.min(...points.map(({ x }) => x)), y: Math.min(...points.map(({ y }) => y)) };
    };
    const turns = foldLines.filter(
      (l) => l.preFold && l.panels.length === 1 && l.panels[0] === pieceId && l.angle,
    );
    const stops = new Map<SceneFoldLine, number[]>();
    if (turns.length) {
      const pitch = SELF_GAP + sceneFabric(simulation?.drapeFabric).thicknessMm / 1000;
      const outline = physicalPieceById.get(pieceId)!.contours[0].vertices;
      const stack = fullTurnBands(
        turns.map((t) => ({ ...t, widthM: (Math.PI * pitch) / 2 })),
        outline.map(({ pointMm: p }) => [p.x / 1000, p.y / 1000] as const),
      );
      // Facing chords can each consume half the clearance between sheets.
      stack?.forEach((band, i) => {
        const line = turns[i]!;
        stops.set(
          line,
          arcStops(band, SELF_GAP / 2).map((d) => d * 1000 * line.side),
        );
      });
    }
    return foldLines.flatMap((line) => {
      if (!line.panels.includes(pieceId) || (line.preFold && !line.angle)) return [];
      const from = corner(line.panels[0]!);
      let to = corner(pieceId);
      if (line.innerOffset && pieceId === line.panels[1]) {
        const picked = {
          x: from.x + 1000 * line.innerOffset[0],
          y: from.y + 1000 * line.innerOffset[1],
        };
        // Preserve the contour snap within the imported guide precision.
        if (distance(picked, to) >= 0.1) to = picked;
      }
      return [
        {
          path: line.path.map(([x, y]) => ({
            x: x * 1000 - from.x + to.x,
            y: y * 1000 - from.y + to.y,
          })),
          // One row for the bend and one for the flat tangent on each side.
          halfMm: line.preFold ? 2 * FOLD_BAND_MESH_MM : FOLD_BAND_MESH_HALF_MM,
          stepMm: FOLD_BAND_MESH_MM,
          aligned: line.preFold && line.panels.length > 1,
          singleTurn: line.preFold && line.panels.length === 1,
          stops: stops.get(line),
        },
      ];
    });
  }
  const meshes = fixture.pieces.map((piece) => ({
    piece,
    ...meshPanel(
      physicalPieceById.get(piece.pieceId)!,
      stations.get(piece.pieceId)!,
      (fixture.authoredPins ?? []).filter(({ pieceId }) => pieceId === piece.pieceId),
      (onSewingLine ? undefined : fixture.authoredHems?.get(piece.pieceId)) ?? [],
      reduceInterior && piece.pieceId !== fineInteriorPieceId,
      signal,
      undefined,
      interiorStations.get(piece.pieceId),
      [...(allowanceLines.get(piece.pieceId) ?? []), ...zipperFoldLines(piece.pieceId)],
      clothFolds.filter(({ pieceId }) => pieceId === piece.pieceId),
      foldMeshBands(piece.pieceId),
      refinePressEdges
        ? fixture.layerPresses?.filter((p) => p.beforePlay && p.upper.pieceId === piece.pieceId)
        : undefined,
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
    if (!placed)
      throw new AssemblyError('placement', `Missing placement for ${piece.pieceId}.`, {
        target: { pieceId: piece.pieceId },
      });
    signal?.throwIfAborted();
    const center = piece.sourceCenterMm;
    for (const [i, point] of flat.entries()) {
      const index = offset + i;
      const position = applyPlacement(folded.get(i) ?? point, center, placed);
      if (position.some((value) => !Number.isFinite(value)))
        throw new AssemblyError('placement', `Non-finite placement for ${piece.pieceId}.`, {
          target: { pieceId: piece.pieceId },
        });
      world.set(position, index * 4);
      sourceMm.set([point[0] + center.x, point[1] + center.y], index * 2);
    }
    for (const [i, j, k] of faces) triangles.push([i + offset, j + offset, k + offset]);
    ranges.push({ pieceId: piece.pieceId, vertexOffset: offset, vertexCount: flat.length });
    offset += flat.length;
  }
  if (useDefaultTorso) layPanels(world, ranges, placements, defaults, layout);
  placeSheetGarment(
    fixture,
    placements,
    defaults,
    ranges,
    bodyPositionsM,
    bodyTriangles,
    sourceMm,
    world,
    triangles,
  );
  const ironPresses = turnSheetBands(
    fixture,
    placements,
    defaults,
    ranges,
    bodyPositionsM,
    bodyTriangles,
    sourceMm,
    world,
    triangles,
  );
  if (stagePair && stage) {
    const initial = ranges.find(({ pieceId }) => pieceId === stage.first);
    if (!initial)
      throw new AssemblyError('placement', 'missing staged piece', {
        target: { pieceId: stage.first },
      });
    const { vertexOffset, vertexCount } = initial;
    for (let vertex = vertexOffset; vertex < vertexOffset + vertexCount; vertex++) {
      world[vertex * 4 + 1]! += stage.liftM;
      world[vertex * 4 + 2]! += stage.depthM;
    }
  }
  for (const [index, { pieceId, vertexOffset, vertexCount }] of ranges.entries()) {
    const piece = pieceById.get(pieceId)!;
    const arm = layout?.arms.find((entry) => entry.piece === pieceId);
    if (!arm) continue;
    const { side, front: frontId } = arm;
    const placed = placements.find((placement) => placement.pieceId === pieceId)!;
    const base = defaults.find((placement) => placement.pieceId === pieceId);
    if (!base) continue;
    const moved = !samePlacement(placed, base);
    signal?.throwIfAborted();
    // A skipped underarm still provides the placement landmarks for the open sleeve.
    const joinsSleeve = ({ sideA, sideB }: ShirtSeam) =>
      sideA.pieceId === pieceId && sideB.pieceId === pieceId;
    const underarm = (placementSeams ?? fixture.seams).find(joinsSleeve);
    if (!underarm)
      throw new AssemblyError('seam', `Missing underarm seam for ${pieceId}.`, {
        target: { pieceId },
      });
    const joinsFrontCap = ({ sideA, sideB }: ShirtSeam) =>
      (sideA.pieceId === pieceId && sideB.pieceId === frontId) ||
      (sideB.pieceId === pieceId && sideA.pieceId === frontId);
    const frontJoin = (placementSeams ?? fixture.seams).find(joinsFrontCap);
    const frontCap =
      frontJoin && (frontJoin.sideA.pieceId === pieceId ? frontJoin.sideA : frontJoin.sideB);
    const capPoint = frontCap && frontCap.samples[Math.floor(frontCap.samples.length / 2)];
    const center = piece.sourceCenterMm;
    const hemPose = meshes[index]!.hemPose;
    const pressedPositionsMm = hemPose.size
      ? new Map(
          Array.from(hemPose, ([vertex, [x, y, z]]) => [
            vertex,
            [x + center.x, y + center.y, z] as const,
          ]),
        )
      : undefined;
    const prewrap: SleevePrewrapInputV1 = {
      side,
      bodyPositionsM,
      bodyTriangles,
      materialPositionsMm: sourceMm,
      outlineMm: piece.contours[0].vertices.flatMap(({ pointMm }) => [pointMm.x, pointMm.y]),
      vertexOffset,
      vertexCount,
      underarmMm: [endpoints(underarm.sideA), endpoints(underarm.sideB)] as const,
      rigidRotationRowMajor: base.rotationRowMajor,
      frontCapPointMm: capPoint && ([capPoint.x, capPoint.y] as const),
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
      if (moved) continue; // the operator's rigid placement is still intact
      throw new AssemblyError(
        'placement',
        `The default ${pieceId} sleeve does not clear this Lekalo mannequin. Move the part to use a manual placement.`,
        { target: { pieceId } },
      );
    }
    if (fixture.gradedShirt && gradedSleeveClearanceM > 0) {
      // A wider sleeve may meet the back before assembly. Give it room along
      // the arm without changing its cut, shoulder stations or wrapping radius.
      const [x, y, z] = report.arm.directionM.map(
        (direction) => direction * gradedSleeveClearanceM,
      );
      for (let vertex = vertexOffset; vertex < vertexOffset + vertexCount; vertex++) {
        world[vertex * 4]! += x!;
        world[vertex * 4 + 1]! += y!;
        world[vertex * 4 + 2]! += z!;
      }
    }
    if (moved) moveWrappedPanel(world, { vertexOffset, vertexCount }, base, placed);
  }

  for (const [index, { flat, triangles, zipperPose }] of meshes.entries()) {
    if (zipperPose.size)
      applyZipperFoldPose(world, ranges[index]!.vertexOffset, flat, triangles, zipperPose);
  }
  separateOverlappingFlatPanels(world, ranges);
  const offsetById = new Map(ranges.map(({ pieceId, vertexOffset }) => [pieceId, vertexOffset]));
  const vertexAt = (piece: string, station: Readonly<{ node: number }>) => {
    if (station.node < 0)
      throw new AssemblyError('piece-mesh', `Missing mesh vertex for a seam on ${piece}.`, {
        target: { pieceId: piece },
      });
    return offsetById.get(piece)! + station.node;
  };
  const heldWaistbands = new Set<string>();
  for (const { pieceId, waistband } of fixture.authoredPatternMarks ?? []) {
    if (!waistband?.stock?.spliceMm || heldWaistbands.has(pieceId)) continue;
    const piece = pieceById.get(pieceId);
    const range = ranges.find((item) => item.pieceId === pieceId);
    const attach = stationPlan.find(({ id }) => id === 'waistband:' + waistband.id + ':attach');
    const placement = placements.find((item) => item.pieceId === pieceId);
    if (
      !piece ||
      !range ||
      !attach ||
      !placement ||
      !samePlacement(
        placement,
        defaults.find((item) => item.pieceId === pieceId),
      )
    )
      continue;
    const waistPointsM = attach.a.map(({ pieceId, station }): Vec3 => {
      const i = vertexAt(pieceId, station) * 4;
      return [world[i]!, world[i + 1]!, world[i + 2]!];
    });
    if (
      startClosedWaistband({
        bodyPositionsM,
        bodyTriangles,
        waistPointsM,
        chartMm: sourceMm,
        worldM: world,
        vertexStart: range.vertexOffset,
        vertexCount: range.vertexCount,
        startX: piece.cameraMm.minX,
        startY: piece.cameraMm.minY,
        widthMm: waistband.widthMm,
        lengthMm: waistband.stock.workingMm,
      })
    )
      heldWaistbands.add(pieceId);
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
  const proportionalSeams = new Set(
    fixture.seams.flatMap(({ id, proportional }) => (proportional ? [id] : [])),
  );
  const zipperRails: FashionCraftZipRail[] = [];
  const seams = stationPlan.flatMap(
    ({ id, operation, a, b, chainMetrics: metrics, zipperArcsM }) => {
      const keep: number[] = [];
      const pairs = a.flatMap((station, i): Vec2[] => {
        const first = vertexAt(station.pieceId, station.station);
        const second = vertexAt(b[i]!.pieceId, b[i]!.station);
        if (first === second) {
          // A shared corner is already one vertex in the cloth and needs no constraint.
          if (proportionalSeams.has(id)) return [];
          throw new AssemblyError('seam', `Degenerate stitch pair on ${id}.`, {
            target: { seamId: id },
          });
        }
        keep.push(i);
        return [[first, second]];
      });
      if (pairs.length < 2 && proportionalSeams.has(id))
        throw new AssemblyError('seam', 'Choose sewing paths with two distinct stitch pairs.', {
          target: { seamId: id },
        });
      let chainMetrics = metrics;
      if (metrics && pairs.length !== a.length) {
        // Move the deleted constraint's measure to the nearest retained station.
        // The native solver requires the total to equal the mean of the chain lengths.
        const weightsM = keep.map(() => 0);
        let retained = 0;
        metrics.weightsM.forEach((weight, index) => {
          const next = keep[retained + 1];
          if (next !== undefined && Math.abs(next - index) < Math.abs(keep[retained]! - index))
            retained++;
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
      const rail = {
        id,
        operation,
        pairs,
        chainMetrics,
        arcs: zipperArcsM && keep.map((index) => zipperArcsM[index]!),
        group: zipper.group,
      };
      const endpoints = casingJoins.map((join) => ({ ...join, group: zipper.group }));
      zipperRails.push(rail, ...endpoints);
      return [rail, ...endpoints].flatMap((run) => zipperRailSeams(run, zipper));
    },
  );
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
  const zipperFinishingOperation =
    Math.max(
      lastOperation,
      0,
      ...seams.map(({ operation }) => operation),
      ...casingStitches.map(({ operation }) => operation),
    ) + 10;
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
  const panels = ranges.map(({ pieceId, vertexOffset, vertexCount }) => {
    const fuse = fixture.authoredInterfacings?.get(pieceId);
    const stock = fixture.fabricByPiece?.get(pieceId);
    const { selection, panel } = panelCloth(
      stock,
      fuse,
      fuse?.weight ? shirtConstructionFeatures(fixture, pieceId)?.grain?.angleDeg : undefined,
      panelFabrics[pieceId],
    );
    if (selection) panelFabrics[pieceId] = selection;
    const meshDetail = layout?.meshDetail?.[pieceId];
    return {
      id: pieceId,
      vertexStart: vertexOffset,
      vertexCount,
      ...panel,
      ...(meshDetail && { meshDetail }),
    };
  });
  const hasPanelFabrics = Object.keys(panelFabrics).length > 0;
  const setup =
    simulation || hasPanelFabrics || heldWaistbands.size
      ? {
          ...simulation,
          closureAfterOperation,
          ...(hasPanelFabrics && { panelFabrics }),
          ...(heldWaistbands.size && {
            holdPanelsUntilFirstSeam: [
              ...new Set([...(simulation?.holdPanelsUntilFirstSeam ?? []), ...heldWaistbands]),
            ],
          }),
        }
      : undefined;
  const activeSewingOperations = new Set(seams.map(({ operation }) => operation));
  const options =
    stagePair && stage
      ? {
          ...setup,
          // A fully open rail remains interactive without scheduling a sewing stage.
          sewingFramesByOperation: Object.fromEntries(
            Object.entries(stage.sewingFrames).filter(([operation]) =>
              activeSewingOperations.has(Number(operation)),
            ),
          ),
          stagePanelsUntilFirstSeam: [stage.first],
          holdPanelsUntilFirstSeam: [...(setup?.holdPanelsUntilFirstSeam ?? []), stage.second],
        }
      : wrapLinked && linked
        ? {
            ...setup,
            holdPanelsUntilFirstSeam: [...(setup?.holdPanelsUntilFirstSeam ?? []), ...linked],
          }
        : setup;
  // The standard cloth contact margin opens very narrow double turns.
  const narrowHemContact = Object.fromEntries(
    [...(onSewingLine ? [] : fixture.authoredFinishes ?? [])].flatMap(
      ([pieceId, edges]): [string, number][] => {
        const width = Math.min(
          ...edges.flatMap(({ kind, foldIn3d, widthMm }) =>
            kind === 'double-hem' && foldIn3d ? [widthMm] : [],
          ),
        );
        return width < 5 ? [[pieceId, Math.min(0.0008, Math.max(0.0001, width * 0.00035))]] : [];
      },
    ),
  );
  const hasNarrowHems = Object.keys(narrowHemContact).length > 0;
  const configured = zipperStitches.length
    ? {
        ...options,
        sewingFramesByOperation: {
          ...options?.sewingFramesByOperation,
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
  const zipperClothFolds = [...zipperConstruction].flatMap(([pieceId, { folds }]) =>
    folds.map(({ id }) => pieceId + ':' + id),
  );
  return {
    version: 1,
    ...(zipperClothFolds.length ? { zipperClothFolds } : {}),
    vertices,
    triangles,
    panels,
    ...(zipperRails.length ? { zipperRails } : {}),
    ...(foldLines.length ? { foldLines } : {}),
    ...(fixture.pieceHolds ? { pieceHolds: fixture.pieceHolds } : {}),
    ...(ironPresses?.length ? { ironPresses } : {}),
    ...(fixture.layerByPiece?.size
      ? { layerLevels: Object.fromEntries(fixture.layerByPiece) }
      : {}),
    fabric: {
      ...sceneFabric(simulation?.drapeFabric),
      sourceVertices: vertices.length,
      sourcePanelVertices: Object.fromEntries(panels.map((p) => [p.id, p.vertexCount])),
      layerReferenceMassKg: layout?.layerReferenceMassKg,
    },
    seams: [...seams, ...casingStitches, ...zipperStitches],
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
    ...(configured ||
    pinnedVertices.size ||
    hemCreases.length ||
    fabricFoldCreases.length ||
    hasNarrowHems
      ? {
          options: {
            ...configured,
            ...(hasNarrowHems
              ? {
                  drapeContactDistanceM: {
                    ...narrowHemContact,
                    ...simulation?.drapeContactDistanceM,
                  },
                }
              : {}),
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

// A layout row on one plane can overlap wide pieces, and the cloth solver refuses
// touching start positions. Step a flat piece forward until it clears the flat
// pieces before it. Wrapped and staged pieces have depth and keep their place.
export function separateOverlappingFlatPanels(
  world: Float32Array,
  ranges: readonly Readonly<{ vertexOffset: number; vertexCount: number }>[],
  stepM = 0.015,
) {
  const flatM = 0.001;
  const marginM = 0.002;
  const boxes = ranges.map(({ vertexOffset, vertexCount }) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let v = vertexOffset; v < vertexOffset + vertexCount; v++)
      for (let k = 0; k < 3; k++) {
        const value = world[v * 4 + k]!;
        if (value < min[k]!) min[k] = value;
        if (value > max[k]!) max[k] = value;
      }
    return { min, max, flat: max[2]! - min[2]! <= flatM };
  });
  const overlaps = (a: (typeof boxes)[number], b: (typeof boxes)[number]) =>
    [0, 1, 2].every((k) => a.min[k]! - marginM <= b.max[k]! && b.min[k]! - marginM <= a.max[k]!);
  for (const [index, box] of boxes.entries()) {
    if (!box.flat) continue;
    let shift = 0;
    while (boxes.slice(0, index).some((other) => other.flat && overlaps(box, other))) {
      box.min[2]! += stepM;
      box.max[2]! += stepM;
      shift += stepM;
    }
    if (!shift) continue;
    const { vertexOffset, vertexCount } = ranges[index]!;
    for (let v = vertexOffset; v < vertexOffset + vertexCount; v++) world[v * 4 + 2]! += shift;
  }
}
