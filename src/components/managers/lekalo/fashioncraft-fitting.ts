import { toAssemblyError } from './assembly-error';
import { displayFabric } from './display-fabric';
import { fittedEdgeThreads } from './display-hems';
import type { MeasurementSurfaceClothLabelV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-label-v1';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  subscribeModelDisplayedTriangleBodyInputInvalidationV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import type {
  MeasurementSurfaceClothGrabV1,
  MeasurementSurfaceClothRayV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { BufferAttribute, BufferGeometry, Plane, Ray, Triangle, Vector3 } from 'three';

import type { ShirtArtworkCutUv } from './artwork';
import { isFastenerClosed } from './fasteners';
import { beforeRelease } from './gpu-fit/fold-resume';
import { fashionCraftButtonMarkers, prepareFashionCraftButtons } from './fashioncraft-buttons';
import { labelCorners } from './garment-label';
import { reinforcementShape } from './reinforcement';
import { hardwareIsTape, lacingRoutes, lacingRungs } from './hardware';
import { markPath } from './pattern-marks';
import { casingFace } from './waistband';
import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { unfoldShirtForFitting } from './cut-on-fold';
import { prepareFashionCraftZippers, projectZipperHandles } from './fashioncraft-zippers';
import {
  prepareFashionCraftZipSurfaces,
  projectFashionCraftZipSurfaces,
  remapFashionCraftZipSurfaces,
} from './fashioncraft-zip-surfaces';
import { prepareTopstitches, projectTopstitches } from './topstitch';
import { prepareQuiltRelief } from './stitch-finish';
import { prepareFashionCraftLayerTacks } from './fashioncraft-layers';
import {
  fashionCraftAttachment,
  locateFashionCraftAttachment,
  type FashionCraftAttachment,
} from './fashioncraft-attachment';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';
import { withPatternCloth } from './panel-cloth';
import { applyShirtReferencePose, referenceSleeves, type ShirtReference } from './shirt-reference';
import { initialFashionCraftPlacements } from './fashioncraft-input';
import { sheetSewingLayers } from './sheet-sewing-layers';
import { closedHeadSizes } from './sheet-button-support';
import { initialButtonSettings } from './button-finishing';
import { prepareFashionCraftCollarFacing } from './fashioncraft-collar-facing';
import { prepareFashionCraftInput, zipperRailRuns, zipperRailSeams } from './fashioncraft-input';
import type { FashionCraftArtworkFold, FashionCraftLateCloth } from './fashioncraft-finished-back';
import type { ShirtFixture } from './fixture';
import type { ShirtClothFrame, ShirtPlacement } from './simulation';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { prepareFashionCraftNetPreview } from './fashioncraft-net-preview';
import type { NetChartPoint } from './net-chart';
import type { AssemblySeam, WeldActivation } from './net-assembly-weld';
import { shirtStitchingContour } from './sewing';
import { prepareShirtFitMap } from './fit-map-data';
import {
  sendFashionCraftBrowserCommands,
  setFashionCraftBrowserPaused,
  startFashionCraftBrowserFit,
} from './fashioncraft-browser-transport';
import { runWasmFitCheck, wasmFitCheckEnabled } from './wasm-fit/wasm-fit-check';
import { fittingFetch } from './wasm-fit/browser-fit';
import { detailedTarget } from './gpu-fit/dense-target';
import { denseSceneOf, refinePieces } from './gpu-fit/dense-scene';
import { fasteningMeshSizes } from './piece-mesh';
import { fasteningFans } from './gpu-fit/fastening-fans';
import { foldChainsForBuild } from './gpu-fit/dense-fold-chain';
import { denseFittingMesh } from './fitting-mesh';
import {
  bodyClearance,
  displayLiftWeight,
  nearestBodyVertex,
  type BodyClearance,
} from './display-clearance';
import { prepareSewnDisplay } from './display-seams';
import { fallenPieceLimitY, fallenPieces, fallenPiecesError } from './fallen-pieces';
import { displayStitchRanges, prepareStitchFaces, type StitchLighting } from './display-stitches';

export const SHIRT_FITTING_ENGINES = {
  fashioncraft: { label: 'FashionCraft', wireName: 'fashioncraft-vbd-ogc' },
  seamstress: { label: 'Seamstress', wireName: 'seamstress-core' },
  // The same engine, computed by its wasm build inside the page (wasm-fit/browser-fit.ts).
  browser: { label: 'Browser', wireName: 'fashioncraft-vbd-ogc' },
  // The GPU step on the golden mannequin's baked body field (gpu-fit/gpu-fit.ts).
  gpu: { label: 'GPU', wireName: 'fashioncraft-vbd-ogc' },
} as const;
export type ShirtFittingEngine = keyof typeof SHIRT_FITTING_ENGINES;

type BaseFashionCraftInput = ReturnType<typeof prepareFashionCraftInput>;
type FashionCraftInput = BaseFashionCraftInput &
  Readonly<{
    panels: readonly (BaseFashionCraftInput['panels'][number] &
      Readonly<{ sourcePieceId?: string }>)[];
    artworkFold?: FashionCraftArtworkFold;
    lateCloth?: FashionCraftLateCloth;
  }>;
type StreamRecord = Record<string, unknown>;
type Point3 = readonly [number, number, number];
type ZipCommand = Readonly<{
  type: 'zip';
  group: string;
  rails: readonly Readonly<{
    id: string;
    runs: readonly Readonly<{
      from: number;
      to: number;
      chainMetrics?: NonNullable<FashionCraftInput['seams'][number]['chainMetrics']>;
    }>[];
  }>[];
}>;
type FreezeCommand = Readonly<{ type: 'freeze'; panels: readonly string[]; frozen: boolean }>;
type FittingEdit = ZipCommand | FreezeCommand;
type DragCommand =
  | FittingEdit
  | Readonly<{ type: 'begin'; vertices: Point3; weights: Point3; target: Point3 }>
  | Readonly<{ type: 'move'; target: Point3 }>
  | Readonly<{ type: 'end' | 'settle' }>;

function preparePreviewChart(
  fixture: ShirtFixture,
  input: FashionCraftInput,
  activeVertices: number,
  fabric: ReturnType<typeof displayFabric>,
) {
  const sourcePieces = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
  const sourceRims = new Map<string, readonly { x: number; y: number }[]>();
  const casingFaces = new Map<string, NonNullable<ReturnType<typeof casingFace>>[]>();
  for (const mark of fixture.authoredPatternMarks ?? []) {
    const face = casingFace(fixture, mark);
    if (!face?.waistband.fabricColor) continue;
    const faces = casingFaces.get(mark.pieceId) ?? [];
    faces.push(face);
    casingFaces.set(mark.pieceId, faces);
    if (!sourceRims.has(mark.pieceId))
      sourceRims.set(
        mark.pieceId,
        sourcePieces.get(mark.pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm),
      );
  }
  const panelForVertex = new Uint32Array(input.vertices.length);
  const panels = input.panels.filter(({ vertexStart }) => vertexStart < activeVertices);
  const indicesByPanel = panels.map(() => new Map<string | undefined, number[]>());
  let end = 0;
  const seen = new Set<string>();
  const represented = new Set<string>();
  for (const [index, panel] of panels.entries()) {
    const { id, vertexStart, vertexCount } = panel;
    const source = panel.sourcePieceId ?? id;
    if (
      !sourcePieces.has(source) ||
      seen.has(id) ||
      !Number.isSafeInteger(vertexCount) ||
      vertexCount <= 0 ||
      vertexStart !== end ||
      vertexStart + vertexCount > activeVertices
    )
      throw new Error('Invalid FashionCraft panel topology.');
    seen.add(id);
    represented.add(source);
    end = vertexStart + vertexCount;
    panelForVertex.fill(index + 1, vertexStart, end);
  }
  if (end !== activeVertices || represented.size !== sourcePieces.size)
    throw new Error('FashionCraft vertices are missing a pattern panel.');

  let faceCount = 0;
  for (const [a, b, c] of input.triangles) {
    if (a >= activeVertices && b >= activeVertices && c >= activeVertices) continue;
    const owner = panelForVertex[a];
    if (!owner || panelForVertex[b] !== owner || panelForVertex[c] !== owner)
      throw new Error('A FashionCraft triangle crosses a panel boundary.');
    const panel = panels[owner - 1]!;
    const pieceId = panel.sourcePieceId ?? panel.id;
    const faces = casingFaces.get(pieceId);
    const rim = sourceRims.get(pieceId);
    let waistbandId: string | undefined;
    if (faces && rim) {
      const first = input.vertices[a]!.flat;
      const second = input.vertices[b]!.flat;
      const third = input.vertices[c]!.flat;
      const centroid = {
        x: (first[0] + second[0] + third[0]) * (1000 / 3),
        y: (first[1] + second[1] + third[1]) * (1000 / 3),
      };
      const face = faces.find(
        ({ outline, path, waistband }) =>
          pointInRing(centroid, outline) ||
          (distanceToPolyline(centroid, path, false) <= waistband.widthMm + 1 &&
            !pointInRing(centroid, rim)),
      );
      waistbandId = face?.waistband.id;
    }
    const parts = indicesByPanel[owner - 1]!;
    const indices = parts.get(waistbandId) ?? [];
    indices.push(a, b, c);
    parts.set(waistbandId, indices);
    faceCount++;
  }
  const corners = new Uint32Array(faceCount * 3);
  const uvsInDrawOrder = new Float32Array(corners.length * 2);
  const patternPositionsMm = new Float32Array(uvsInDrawOrder.length);
  const cottonWeaveUvInDrawOrder = fabric.hasCotton
    ? new Float32Array(uvsInDrawOrder.length)
    : undefined;
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  let corner = 0;
  const ranges = panels
    .flatMap(({ id, sourcePieceId }, index) => {
      const pieceId = sourcePieceId ?? id;
      const parts = indicesByPanel[index]!;
      if (!parts.size) throw new Error(`FashionCraft panel ${id} has no triangles.`);
      return Array.from(parts, ([waistbandId, indices]) => ({ id, pieceId, waistbandId, indices }));
    })
    .map(({ id, pieceId, waistbandId, indices }) => {
      const { minX, minY, maxX, maxY } = sourcePieces.get(pieceId)!.cameraMm;
      if (!(maxX > minX && maxY > minY)) throw new Error(`Invalid artwork chart for ${id}.`);
      const triangleOffset = corner / 3;
      const fold = input.artworkFold?.pieceId === id ? input.artworkFold : undefined;
      const { fabricPreset, inheritsFabric, weave } = fabric.cut(id, pieceId);
      for (let i = 0; i < indices.length; i += 3) {
        const vertices = indices.slice(i, i + 3);
        const flat = vertices.map((vertex) => input.vertices[vertex]!.flat);
        const foldSide =
          fold &&
          flat.reduce((sum, [x, y]) => {
            const [a, b] = fold.axis;
            return sum + (x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0]);
          }, 0) < 0;
        for (const [j, vertex] of vertices.entries()) {
          let [x, y] = flat[j]!;
          if (cottonWeaveUvInDrawOrder) weave(cottonWeaveUvInDrawOrder, corner, x, y);
          if (fold && foldSide) {
            const [a, b, c, d, e, f] = fold.leftSourceTransform;
            [x, y] = [a * x + b * y + c, d * x + e * y + f];
          }
          if (!Number.isFinite(x) || !Number.isFinite(y))
            throw new Error(`Invalid FashionCraft chart coordinates for ${id}.`);
          corners[corner] = vertex;
          patternPositionsMm[corner * 2] = x * 1000;
          patternPositionsMm[corner * 2 + 1] = y * 1000;
          uvsInDrawOrder[corner * 2] = unit((x * 1000 - minX) / (maxX - minX));
          uvsInDrawOrder[corner * 2 + 1] = unit((y * 1000 - minY) / (maxY - minY));
          corner++;
        }
      }
      return {
        pieceId,
        waistbandId,
        triangleOffset,
        triangleCount: indices.length / 3,
        fabricPreset,
        inheritsFabric,
      };
    });
  const artwork: ShirtArtworkCutUv = { uvsInDrawOrder, ranges };
  return {
    corners,
    artwork,
    cottonWeaveUvInDrawOrder,
    patternPositionsMm,
    ranges: ranges.map((range) => ({ ...range, patternPieceId: range.pieceId, color: 0xe7d9c8 })),
  };
}

function ownsZipperRun(railId: string, seamId: string) {
  return (
    seamId === railId ||
    (seamId.startsWith(railId + ':zip:') && /^\d+$/.test(seamId.slice(railId.length + 5)))
  );
}

function orderedSeamPairs(input: FashionCraftInput) {
  const byOperation = new Map<number, (readonly [number, number])[]>();
  for (const { operation, pairs } of input.seams) {
    const existing = byOperation.get(operation);
    if (existing) existing.push(...pairs);
    else byOperation.set(operation, [...pairs]);
  }
  return byOperation;
}

/**
 * The direction of the display lift: each vertex's own normal, but one shared normal for vertices sewn
 * together (both sides of a seam pair, and every piece meeting at a node), so the seam's sides are
 * lifted alike and do not part on the screen. A side facing the other way counts reversed.
 */
function sewnLiftNormals(
  normals: { getComponent(index: number, component: number): number },
  vertexCount: number,
  seams: readonly { readonly pairs: readonly (readonly [number, number])[] }[],
  triangles: readonly (readonly number[])[],
): Float32Array {
  const out = new Float32Array(vertexCount * 3);
  for (let vertex = 0; vertex < vertexCount; vertex++)
    for (let k = 0; k < 3; k++) out[vertex * 3 + k] = normals.getComponent(vertex, k);
  const parent = new Int32Array(vertexCount).map((_, vertex) => vertex);
  const root = (vertex: number) => {
    while (parent[vertex] !== vertex) vertex = parent[vertex] = parent[parent[vertex]!]!;
    return vertex;
  };
  let sewn = false;
  for (const { pairs } of seams)
    for (const [a, b] of pairs)
      if (a < vertexCount && b < vertexCount && root(a) !== root(b)) {
        parent[root(a)] = root(b);
        sewn = true;
      }
  if (!sewn) return out;
  const sum = new Float32Array(vertexCount * 3);
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const group = root(vertex);
    // the group root's own normal sets which way the members count
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += out[group * 3 + k]! * out[vertex * 3 + k]!;
    const sign = dot < 0 ? -1 : 1;
    for (let k = 0; k < 3; k++) sum[group * 3 + k] += sign * out[vertex * 3 + k]!;
  }
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const group = root(vertex);
    const length = Math.hypot(sum[group * 3]!, sum[group * 3 + 1]!, sum[group * 3 + 2]!);
    if (!length) continue;
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += sum[group * 3 + k]! * out[vertex * 3 + k]!;
    const sign = dot < 0 ? -1 : 1;
    for (let k = 0; k < 3; k++) out[vertex * 3 + k] = (sign * sum[group * 3 + k]!) / length;
  }
  // a seam's cut nodes between two of its stations (a denser mesh than its stations) take the stations'
  // normals, mixed by their place along the run, so both sides between the stations are lifted alike too
  for (const { from, to, path } of seamRuns(triangles, vertexCount, seams)) {
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += out[from * 3 + k]! * out[to * 3 + k]!;
    const sign = dot < 0 ? -1 : 1;
    for (const [index, vertex] of path.entries()) {
      const t = (index + 1) / (path.length + 1);
      const n = [0, 1, 2].map((k) => (1 - t) * out[from * 3 + k]! + t * sign * out[to * 3 + k]!);
      const length = Math.hypot(n[0]!, n[1]!, n[2]!);
      if (!length) continue;
      let own = 0;
      for (let k = 0; k < 3; k++) own += n[k]! * normals.getComponent(vertex, k);
      for (let k = 0; k < 3; k++) out[vertex * 3 + k] = ((own < 0 ? -1 : 1) * n[k]!) / length;
    }
  }
  return out;
}

const seamRunCache = new WeakMap<object, { from: number; to: number; path: number[] }[]>();

/** The cut nodes strictly between each two neighbouring stations of a seam side, along the cut. */
function seamRuns(
  triangles: readonly (readonly number[])[],
  vertexCount: number,
  seams: readonly { readonly pairs: readonly (readonly [number, number])[] }[],
) {
  const key = seams;
  const cached = seamRunCache.get(key);
  if (cached) return cached;
  const edges = new Map<number, number>();
  for (const [a, b, c] of triangles)
    for (const [u, v] of [
      [a!, b!],
      [b!, c!],
      [c!, a!],
    ] as const) {
      const id = Math.min(u, v) * vertexCount + Math.max(u, v);
      edges.set(id, (edges.get(id) ?? 0) + 1);
    }
  const cut = new Map<number, number[]>();
  for (const [id, count] of edges) {
    if (count !== 1) continue;
    const u = Math.floor(id / vertexCount),
      v = id % vertexCount;
    (cut.get(u) ?? cut.set(u, []).get(u)!).push(v);
    (cut.get(v) ?? cut.set(v, []).get(v)!).push(u);
  }
  const sewn = new Set<number>();
  for (const { pairs } of seams) for (const [a, b] of pairs) sewn.add(a).add(b);
  const runs: { from: number; to: number; path: number[] }[] = [];
  for (const { pairs } of seams)
    for (let i = 1; i < pairs.length; i++)
      for (const side of [0, 1] as const) {
        const from = pairs[i - 1]![side],
          to = pairs[i]![side];
        for (const first of cut.get(from) ?? []) {
          const path: number[] = [];
          let [previous, vertex] = [from, first];
          while (!sewn.has(vertex) && path.length < vertexCount) {
            path.push(vertex);
            const next = (cut.get(vertex) ?? []).find((v) => v !== previous);
            if (next === undefined) break;
            [previous, vertex] = [vertex, next];
          }
          if (vertex === to && path.length) {
            runs.push({ from, to, path });
            break;
          }
        }
      }
  seamRunCache.set(key, runs);
  return runs;
}

function expandSeams(
  positions: Float32Array,
  pairs: readonly (readonly [number, number])[],
): Float32Array {
  const segments = new Float32Array(pairs.length * 6);
  for (const [index, [a, b]] of pairs.entries()) {
    segments.set(positions.subarray(a * 3, a * 3 + 3), index * 6);
    segments.set(positions.subarray(b * 3, b * 3 + 3), index * 6 + 3);
  }
  return segments;
}

function parseRecord(line: string): StreamRecord {
  const record: unknown = JSON.parse(line);
  if (!record || typeof record !== 'object' || Array.isArray(record))
    throw new Error('The local fitting runner returned an invalid record.');
  return record as StreamRecord;
}

async function localFailure(response: Response, fallback: string): Promise<Error> {
  const detail = (await response.text()).trim();
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      const record = parseRecord(detail);
      const message = record.message ?? record.error;
      if (typeof message === 'string' && message.trim())
        return new Error(message.trim().slice(0, 420));
    } catch {
      // The response code remains useful when the worker or transport returned malformed JSON.
    }
    return new Error(fallback);
  }
  return new Error(detail.slice(0, 420) || fallback);
}

function prepareNetArtwork(
  fixture: ShirtFixture,
  net: ReturnType<typeof prepareFashionCraftNetPreview | typeof prepareSewnDisplay>,
  fabric: ReturnType<typeof displayFabric>,
) {
  const sources = new Map(fixture.pieces.map(({ pieceId, cameraMm }) => [pieceId, cameraMm]));
  const uvsInDrawOrder = new Float32Array(net.corners.length * 2);
  const patternPositionsMm = new Float32Array(uvsInDrawOrder.length);
  const cottonWeaveUvInDrawOrder = fabric.hasCotton
    ? new Float32Array(uvsInDrawOrder.length)
    : undefined;
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  const ranges = net.ranges.map((range) => {
    const { panelId, pieceId, triangleOffset, triangleCount } = range;
    const waistbandId = 'waistbandId' in range ? range.waistbandId : undefined;
    const { minX, minY, maxX, maxY } = sources.get(pieceId)!;
    const { fabricPreset, inheritsFabric, weave } = fabric.cut(panelId, pieceId);
    for (let i = triangleOffset * 3; i < (triangleOffset + triangleCount) * 3; i++) {
      const vertex = net.corners[i]!;
      const [x, y] = net.flat(vertex);
      patternPositionsMm[i * 2] = x * 1000;
      patternPositionsMm[i * 2 + 1] = y * 1000;
      uvsInDrawOrder[i * 2] = unit((x * 1000 - minX) / (maxX - minX));
      uvsInDrawOrder[i * 2 + 1] = unit((y * 1000 - minY) / (maxY - minY));
      if (cottonWeaveUvInDrawOrder) {
        const [u, v] = net.physicalFlat(vertex);
        weave(cottonWeaveUvInDrawOrder, i, u, v);
      }
    }
    return { pieceId, triangleOffset, triangleCount, fabricPreset, inheritsFabric, waistbandId };
  });
  const artwork: ShirtArtworkCutUv = { uvsInDrawOrder, ranges };
  return {
    artwork,
    cottonWeaveUvInDrawOrder,
    patternPositionsMm,
    ranges: ranges.map((range) => ({ ...range, patternPieceId: range.pieceId, color: 0xe7d9c8 })),
  };
}

function clothRay({ origin, direction }: MeasurementSurfaceClothRayV1): Ray | null {
  const values = [origin.x, origin.y, origin.z, direction.x, direction.y, direction.z];
  const heading = new Vector3(direction.x, direction.y, direction.z);
  if (!values.every(Number.isFinite) || !(heading.lengthSq() > 0)) return null;
  return new Ray(new Vector3(origin.x, origin.y, origin.z), heading.normalize());
}

function pickClothPoint(
  ray: Ray,
  positions: Float32Array,
  corners: Uint32Array,
  triangleIndex?: number,
) {
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const hit = new Vector3();
  const best = new Vector3();
  let distance = Infinity;
  let triangle = -1;

  // The stage has already skipped hidden layers and tested body occlusion.
  // Keep the exact visible face, including when a click becomes a drag later.
  const first = (triangleIndex ?? 0) * 3;
  const end = triangleIndex === undefined ? corners.length : first + 3;
  if (!Number.isInteger(first) || first < 0 || end > corners.length) return null;
  for (let i = first; i < end; i += 3) {
    a.fromArray(positions, corners[i]! * 3);
    b.fromArray(positions, corners[i + 1]! * 3);
    c.fromArray(positions, corners[i + 2]! * 3);
    if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
    const distanceToHit = ray.origin.distanceToSquared(hit);
    if (!(distanceToHit < distance)) continue;
    distance = distanceToHit;
    triangle = i;
    best.copy(hit);
  }
  if (triangle < 0) return null;

  const vertices = [corners[triangle]!, corners[triangle + 1]!, corners[triangle + 2]!] as const;
  a.fromArray(positions, vertices[0] * 3);
  b.fromArray(positions, vertices[1] * 3);
  c.fromArray(positions, vertices[2] * 3);
  const barycentric = Triangle.getBarycoord(best, a, b, c, hit);
  if (!barycentric) return null;
  barycentric.clampScalar(0, 1);
  const sum = barycentric.x + barycentric.y + barycentric.z;
  if (!Number.isFinite(sum) || !(sum > 0)) return null;
  const weights: Point3 = barycentric.multiplyScalar(1 / sum).toArray();
  return {
    triangleOffset: triangle,
    vertices,
    weights,
    target: best.toArray(),
    plane: new Plane().setFromNormalAndCoplanarPoint(ray.direction, best),
  };
}

/**
 * Display only: each cloth vertex is drawn this far off the body along its normal, turned away from
 * the nearest mannequin vertex. The solver keeps every vertex outside the body, but a large flat
 * triangle between two such vertices can cut a convex part (the shoulder) by up to ~3.5 mm.
 */
const DISPLAY_LIFT_M = Number(
  new URLSearchParams(globalThis.location?.search).get('lift') ?? 0.003,
);

// A repeat Play of the same pattern version (the editor's fixture object), placements and mannequin
// reuses its scene: the sleeve prewrap, panel meshing and seam pairing take over a second.
const PATTERN_SCENES_KEPT = 3;
const patternScenes = new WeakMap<object, { key: string; scene: FashionCraftInput }[]>();
type PatternSceneOptions = NonNullable<Parameters<typeof prepareFashionCraftInput>[3]>;
const objectIds = new WeakMap<object, number>();
let objectsSeen = 0;
const objectId = (value: object | undefined) => {
  if (!value) return 0;
  let id = objectIds.get(value);
  if (id === undefined) objectIds.set(value, (id = ++objectsSeen));
  return id;
};
function patternSceneOf(
  version: object,
  key: string,
  make: () => FashionCraftInput,
): FashionCraftInput {
  const kept = patternScenes.get(version) ?? [];
  const hit = kept.find((entry) => entry.key === key);
  if (hit) {
    console.info('[dense] same pattern version as a recent Play, its scene reused');
    return structuredClone(hit.scene);
  }
  const scene = make();
  try {
    kept.unshift({ key, scene: structuredClone(scene) });
    kept.length = Math.min(kept.length, PATTERN_SCENES_KEPT);
    patternScenes.set(version, kept);
  } catch {
    // a scene that cannot be copied is not kept
  }
  return scene;
}

/** Move an attachment from one mesh of the shirt to another by its point on the pattern. */
function denseAttachment(from: FashionCraftInput, to: FashionCraftInput) {
  return (attachment: FashionCraftAttachment): FashionCraftAttachment => {
    const first = attachment.vertices[0];
    const panel = from.panels.find(
      ({ vertexStart, vertexCount }) => first >= vertexStart && first < vertexStart + vertexCount,
    );
    if (!panel) return attachment;
    const point = [0, 1].map((axis) =>
      attachment.vertices.reduce(
        (sum, vertex, corner) =>
          sum + attachment.weights[corner]! * from.vertices[vertex]!.flat[axis]!,
        0,
      ),
    ) as [number, number];
    const found = locateFashionCraftAttachment(to, panel.id, point);
    if (found) return found;
    const target = to.panels.find(({ id }) => id === panel.id);
    if (!target) throw new Error(`The dense shirt has no ${panel.id}.`);
    let best = target.vertexStart;
    let bestDistance = Infinity;
    for (
      let vertex = target.vertexStart;
      vertex < target.vertexStart + target.vertexCount;
      vertex++
    ) {
      const [x, y] = to.vertices[vertex]!.flat;
      const distance = (x - point[0]) ** 2 + (y - point[1]) ** 2;
      if (distance < bestDistance) [best, bestDistance] = [vertex, distance];
    }
    return { vertices: [best, best, best], weights: [1, 0, 0] };
  };
}

const maximumSettleFrames = 96;
/** A runner that reports its own rest (the GPU fit) is followed until it rests, at most 15 s. */
const maximumCoreSettleFrames = 900;
const quietSettleFrames = 6;
const quietRmsStepM = 0.0003;
const quietMaximumStepM = 0.0015;

function clothNearRest(previous: Float32Array, next: Float32Array): boolean {
  let squaredMovement = 0;
  for (let index = 0; index < next.length; index += 3) {
    const dx = next[index]! - previous[index]!;
    const dy = next[index + 1]! - previous[index + 1]!;
    const dz = next[index + 2]! - previous[index + 2]!;
    const squaredStep = dx * dx + dy * dy + dz * dz;
    if (squaredStep > quietMaximumStepM * quietMaximumStepM) return false;
    squaredMovement += squaredStep;
  }
  return squaredMovement <= (next.length / 3) * quietRmsStepM * quietRmsStepM;
}

function createClothGrab({
  sessionId,
  sendCommands,
  settleFrameLimit,
  signal,
  isCurrent,
  getPositions,
  pick,
  onDragChange,
  onFailure,
}: Readonly<{
  sessionId: string;
  sendCommands: (commands: readonly unknown[], signal: AbortSignal) => Promise<void>;
  settleFrameLimit: number | undefined;
  signal: AbortSignal;
  isCurrent: () => boolean;
  getPositions: () => Float32Array | undefined;
  onDragChange?: (active: boolean) => void;
  pick: (
    ray: Ray,
    triangleIndex?: number,
  ) => (NonNullable<ReturnType<typeof pickClothPoint>> & { sourceTarget?: Point3 }) | null;
  onFailure: (error: Error) => void;
}>) {
  let held:
    | {
        plane: Plane;
        vertices: Point3;
        weights: Point3;
        targetOffset?: Vector3;
        target?: Point3;
        followSteps: number | 'solver';
      }
    | undefined;
  let requestId = 0;
  let nativeGrab = false;
  let pendingEdit:
    | {
        command: FittingEdit;
        apply: () => void;
        resolve: () => void;
        reject: (error: Error) => void;
      }
    | undefined;
  let inFlight: { command: DragCommand; requestId: number } | undefined;
  let queuedBegin: Extract<DragCommand, { type: 'begin' }> | undefined;
  let moveTarget: Point3 | undefined;
  let releaseRequested = false;
  let settling: { remaining: number | undefined; quiet: number } | undefined;
  let paused = false;
  let atRest = false;
  let settleFrame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelScheduledSettle() {
    if (settleFrame === undefined) return;
    window.cancelAnimationFrame(settleFrame);
    settleFrame = undefined;
  }

  function pauseWhenHidden() {
    if (document.hidden) cancelScheduledSettle();
    else flush();
  }
  document.addEventListener('visibilitychange', pauseWhenHidden);

  function dispose() {
    clearTimeout(timer);
    cancelScheduledSettle();
    document.removeEventListener('visibilitychange', pauseWhenHidden);
    pendingEdit?.reject(new Error('The active fitting ended.'));
    pendingEdit = undefined;
    held = undefined;
    queuedBegin = undefined;
    moveTarget = undefined;
    releaseRequested = false;
    settling = undefined;
    inFlight = undefined;
  }

  function send(command: DragCommand) {
    if (!isCurrent() || signal.aborted) return;
    const pending = { command, requestId: ++requestId };
    inFlight = pending;
    timer = setTimeout(() => {
      if (inFlight === pending && !signal.aborted)
        onFailure(new Error('The local fitting runner did not acknowledge the cloth movement.'));
    }, 30_000);

    void sendCommands([{ ...command, requestId: pending.requestId }], signal).catch(
      (reason: unknown) => {
        if (inFlight !== pending || signal.aborted) return;
        onFailure(reason instanceof Error ? reason : new Error(String(reason)));
      },
    );
  }

  function flush() {
    if (inFlight || signal.aborted) return;
    if (queuedBegin) {
      const command = queuedBegin;
      queuedBegin = undefined;
      send(command);
    } else if (
      pendingEdit &&
      (pendingEdit.command.type === 'zip' || (!held && !releaseRequested))
    ) {
      send(pendingEdit.command);
    } else if (moveTarget) {
      const target = moveTarget;
      moveTarget = undefined;
      send({ type: 'move', target });
    } else if (releaseRequested) {
      releaseRequested = false;
      send({ type: 'end' });
    } else if (!paused && !document.hidden && held?.target && held.followSteps) {
      // The solver measures progress on the physical triangle. A separate
      // cutoff here loses short pulls in a close view.
      if (held.followSteps === 'solver') {
        held.followSteps = 0;
        send({ type: 'move', target: held.target });
        return;
      }
      const positions = getPositions();
      if (!positions) return;
      const { target, vertices, weights } = held;
      const [a, b, c] = vertices.map((index) => index * 3);
      const [wa, wb, wc] = weights;
      const distance = Math.hypot(
        target[0] - (positions[a]! * wa + positions[b]! * wb + positions[c]! * wc),
        target[1] - (positions[a + 1]! * wa + positions[b + 1]! * wb + positions[c + 1]! * wc),
        target[2] - (positions[a + 2]! * wa + positions[b + 2]! * wb + positions[c + 2]! * wc),
      );
      if (distance > 0.003) {
        held.followSteps--;
        send({ type: 'move', target });
      }
    } else if (!paused && settling && settleFrame === undefined && !document.hidden) {
      settleFrame = window.requestAnimationFrame(() => {
        settleFrame = undefined;
        if (
          paused ||
          !settling ||
          inFlight ||
          held ||
          document.hidden ||
          !isCurrent() ||
          signal.aborted
        )
          return;
        if (settling.remaining !== undefined) settling.remaining--;
        send({ type: 'settle' });
      });
    }
  }

  function startSettling() {
    atRest = false;
    settling = { remaining: settleFrameLimit, quiet: 0 };
    flush();
  }

  const canBegin = () =>
    atRest &&
    !paused &&
    isCurrent() &&
    !signal.aborted &&
    !inFlight &&
    !held &&
    !pendingEdit &&
    !queuedBegin &&
    !releaseRequested;
  const grab: MeasurementSurfaceClothGrabV1 = {
    canBegin,
    begin(pointer, triangleIndex) {
      if (!canBegin()) return false;
      const ray = clothRay(pointer);
      if (!ray) return false;
      const picked = pick(ray, triangleIndex);
      if (!picked) return false;
      atRest = false;
      cancelScheduledSettle();
      settling = undefined;
      held = {
        plane: picked.plane,
        vertices: picked.vertices,
        weights: picked.weights,
        targetOffset: picked.sourceTarget
          ? new Vector3().fromArray(picked.sourceTarget).sub(new Vector3().fromArray(picked.target))
          : undefined,
        followSteps: 0,
      };
      // Capture the triangle visible under the pointer on this resting frame.
      queuedBegin = {
        type: 'begin',
        vertices: picked.vertices,
        weights: picked.weights,
        target: picked.sourceTarget ?? picked.target,
      };
      onDragChange?.(true);
      flush();
      return true;
    },
    move(pointer) {
      if (!held || !isCurrent() || signal.aborted) return;
      const point = clothRay(pointer)?.intersectPlane(held.plane, new Vector3());
      if (!point) return;
      if (held.targetOffset) point.add(held.targetOffset);
      held.target = moveTarget = point.toArray();
      // Fallback for runners without feedback on the current pointer target.
      held.followSteps = 10;
      flush();
    },
    end() {
      if (!held) return;
      held = undefined;
      releaseRequested = true;
      onDragChange?.(false);
      flush();
    },
  };

  return {
    grab,
    dispose,
    startSettling,
    setPaused(value: boolean) {
      paused = value;
      if (paused) cancelScheduledSettle();
      else if (!settling) startSettling();
      else flush();
    },
    edit(command: FittingEdit, apply: () => void) {
      return new Promise<void>((resolve, reject) => {
        if (!isCurrent() || signal.aborted || pendingEdit) {
          reject(new Error('The active fitting cannot accept this change.'));
          return;
        }
        cancelScheduledSettle();
        pendingEdit = { command, apply, resolve, reject };
        flush();
      });
    },
    rejectEdit(id: unknown, error: Error) {
      if (!pendingEdit || inFlight?.command !== pendingEdit.command || id !== inFlight.requestId)
        return false;
      pendingEdit.reject(error);
      pendingEdit = undefined;
      clearTimeout(timer);
      inFlight = undefined;
      flush();
      return true;
    },
    acknowledge(
      id: unknown,
      active: boolean,
      positions: Float32Array,
      frame: (status: string) => void,
      resting?: boolean,
      follow?: boolean,
    ) {
      const command = inFlight?.command.type;
      if (
        !inFlight ||
        id !== inFlight.requestId ||
        active !==
          (command === 'zip' || command === 'freeze'
            ? nativeGrab
            : command === 'begin' || command === 'move')
      )
        throw new Error('The local fitting runner returned an unexpected cloth movement.');
      nativeGrab = active;
      // Only the latest pointer sample can renew one follow-up. A newer
      // mouse event replaces the target array even at identical coordinates.
      if (
        held &&
        !moveTarget &&
        inFlight.command.type === 'move' &&
        inFlight.command.target === held.target &&
        follow !== undefined
      )
        held.followSteps = follow ? 'solver' : 0;
      // The last move may arrive after pointer-up. Never advertise that
      // outstanding sample as another opportunity to take the cloth.
      let status = active
        ? held
          ? 'Dragging cloth'
          : 'Settling cloth'
        : paused
          ? 'Cloth paused'
          : 'Cloth ready';
      if (command === 'zip' || command === 'freeze') {
        if (!pendingEdit)
          throw new Error('The local fitting runner returned an unexpected fitting change.');
        pendingEdit.apply();
        pendingEdit.resolve();
        pendingEdit = undefined;
      }
      if (command === 'end' || (command === 'zip' && !active) || (command === 'freeze' && !paused))
        startSettling();
      if (
        settling &&
        resting !== undefined &&
        settling.remaining !== undefined &&
        command === 'end'
      )
        settling.remaining = maximumCoreSettleFrames;
      if (settling && resting !== undefined) {
        // the runner knows when its cloth rests: follow it instead of judging a few frames
        if (resting && command === 'settle') {
          status = 'Cloth at rest';
          settling = undefined;
        } else if (settling.remaining === 0) {
          status = 'Cloth settling paused';
          settling = undefined;
        } else {
          status = paused ? 'Cloth paused' : 'Settling cloth';
        }
      } else if (settling) {
        const previous = getPositions();
        if (command === 'settle') {
          settling.quiet = previous && clothNearRest(previous, positions) ? settling.quiet + 1 : 0;
        }
        if (settling.quiet >= quietSettleFrames) {
          status = 'Cloth at rest';
          settling = undefined;
        } else if (settling.remaining === 0) {
          status = 'Cloth settling paused';
          settling = undefined;
        } else {
          status = paused ? 'Cloth paused' : 'Settling cloth';
        }
      }
      atRest = status === 'Cloth at rest';
      frame(status);
      clearTimeout(timer);
      inFlight = undefined;
      flush();
    },
  };
}

function gapMillimeters(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value * 1000) || value < 0)
    throw new Error('The local fitting runner returned an invalid seam gap.');
  return value * 1000;
}

const buttonGapLabel = (value: unknown) =>
  value == null ? '' : ` · buttons ${gapMillimeters(value).toFixed(1)} mm`;

function readPositions(value: unknown, vertexCount: number): Float32Array {
  if (!Array.isArray(value) || value.length !== vertexCount)
    throw new Error('The local fitting runner changed the source vertex count.');
  const positions = new Float32Array(vertexCount * 3);
  for (const [index, point] of value.entries()) {
    if (!Array.isArray(point) || point.length !== 3)
      throw new Error('The local fitting runner returned an invalid cloth vertex.');
    for (const [axis, coordinate] of point.entries()) {
      if (typeof coordinate !== 'number' || !Number.isFinite(Math.fround(coordinate)))
        throw new Error('The local fitting runner returned a non-finite cloth vertex.');
      positions[index * 3 + axis] = coordinate;
    }
  }
  return positions;
}

async function* readRecords(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
  maximumLineCharacters: number,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  while (true) {
    signal.throwIfAborted();
    const { value, done } = await reader.read();
    pending += decoder.decode(value, { stream: !done });
    let start = 0;
    for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n', start)) {
      if (end - start > maximumLineCharacters) throw new Error('A fitting frame is too large.');
      const line = pending.slice(start, end).trim();
      if (line) yield parseRecord(line);
      start = end + 1;
    }
    pending = pending.slice(start);
    if (pending.length > maximumLineCharacters) throw new Error('A fitting frame is too large.');
    if (done) break;
  }
  if (pending.trim()) yield parseRecord(pending.trim());
}

type RequestOptions = Readonly<{
  placementSeams?: ShirtFixture['seams'];
  gradedSleeveClearanceM?: number;
  supportFrontDuringAssembly?: boolean;
  engine: ShirtFittingEngine;
  materialId?: string;
  drapeFabric?: string;
  useDefaultTorso?: boolean;
  useReferenceMannequin?: boolean;
  formPlacket?: boolean;
  stageLastPlacketButton?: boolean;
  retainPlacketContact?: boolean;
  buttoned?: boolean;
  reference?: Readonly<{ fixture: ShirtFixture; binding: ShirtReference }>;
  unfastened?: readonly string[];
  onArtworkChart?: (chart: ShirtArtworkCutUv) => void;
  onFitReady?: () => void;
  onDragChange?: (active: boolean) => void;
  onPlayback?: (setPaused: (paused: boolean) => Promise<void>) => void;
  onInteractionError?: (message: string) => void;
}>;

export const SHIRT_NATIVE_FITTING_AVAILABLE = true;
export const FITTING_MANNEQUIN_CHANGED = 'The mannequin changed. Run the fitting again.';

export async function playLocalShirtFitting(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  input: ModelDisplayedTriangleBodyOwnedInputV1,
  signal: AbortSignal,
  onFrame: (cloth: ShirtClothFrame, status: string) => void,
  options: RequestOptions,
) {
  if (options.engine === 'seamstress') throw new Error('Seamstress unavailable');
  signal.throwIfAborted();
  const askedAt = performance.now();
  const engine = SHIRT_FITTING_ENGINES[options.engine];
  const displayedBody = projectCurrentModelDisplayedTriangleBodyInputV1(input);
  if (!displayedBody) throw new Error('The rendered Lekalo mannequin is unavailable.');
  const bodyChanged = new AbortController();
  const bodyChangedError = new Error(FITTING_MANNEQUIN_CHANGED);
  const unbindBody = subscribeModelDisplayedTriangleBodyInputInvalidationV1(input, () =>
    bodyChanged.abort(bodyChangedError),
  );
  const sourceSignal = AbortSignal.any([signal, bodyChanged.signal]);
  const lostInteraction = new AbortController();
  const requestSignal = AbortSignal.any([sourceSignal, lostInteraction.signal]);
  // The mannequin check compares the whole displayed body (~10 ms); a passed check holds for a
  // quarter second, so frames and the stage do not repeat it many times a second.
  let currentAt = -Infinity;
  const isCurrent = () => {
    if (sourceSignal.aborted) return false;
    const now = performance.now();
    if (now - currentAt < 250) return true;
    const current = input.isCurrent();
    currentAt = current ? now : -Infinity;
    return current;
  };
  const geometry = new BufferGeometry();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let live: ReturnType<typeof createClothGrab> | undefined;
  let lastFrame: (ShirtClothFrame & StitchLighting) | undefined;
  let final: { step: number; maximumSeamGapMm: number; elapsedMs: number } | undefined;
  const patternVersion = fixture;
  const bodyKey = `${displayedBody.hashes.bodyPositionsFloat32LeSha256}:${displayedBody.hashes.bodyTrianglesUint32LeSha256}`;
  const placementsKey = JSON.stringify(placements);
  try {
    const stitchPattern = fittedEdgeThreads(fixture);
    fixture = unfoldShirtForFitting(fixture);
    const layout = fixture.panelLayout;
    const present = new Set(fixture.pieces.map(({ pieceId }) => pieceId));
    const binding = options.reference?.binding;
    const sample = options.reference?.fixture;
    const samplePlacement = sample ? initialFashionCraftPlacements(sample) : undefined;
    const sceneOptions: PatternSceneOptions = {
      onSewingLine: true,
      placementSeams: options.placementSeams,
      gradedSleeveClearanceM: options.gradedSleeveClearanceM,
      useDefaultTorso: options.useDefaultTorso && !!layout,
      stageDefaultCollar: !!layout?.stage,
      simulation: {
        assemblyFrontPanels:
          options.supportFrontDuringAssembly && layout?.supports?.every((id) => present.has(id))
            ? layout.supports
            : undefined,
        sewingFramesPerOperation: 12,
        drapeFrames: 45,
        frameEvery: 1,
        iterations: 8,
        maxSubsteps: 8,
        drapeFabric: options.drapeFabric,
        pressSeams: Object.fromEntries(
          fixture.seams
            .filter(({ pressFlat, zipper }) => pressFlat && !zipper)
            .map(({ id }) => [id, 6]),
        ),

        closureAfterOperation: layout?.closeAfter ?? fixture.seams.at(-1)?.operationNumber,
        holdPanelsUntilFirstSeam: layout?.arms
          .map((arm) => arm.piece)
          .filter((id) => present.has(id)),
      },
    };
    const sceneKey = (keyed: PatternSceneOptions) =>
      JSON.stringify([
        bodyKey,
        placementsKey,
        objectId(keyed.placementSeams),
        { ...keyed, placementSeams: undefined },
      ]);
    const initialRequest = patternSceneOf(patternVersion, sceneKey(sceneOptions), () =>
      prepareFashionCraftInput(fixture, placements, displayedBody, {
        ...sceneOptions,
        signal: requestSignal,
      }),
    );
    let request: FashionCraftInput = initialRequest;
    if (options.reference && sample && samplePlacement) {
      const source = prepareFashionCraftInput(sample, samplePlacement, displayedBody, {
        signal: requestSignal,
        useDefaultTorso: true,
        stageDefaultCollar: false,
      });
      request = applyShirtReferencePose(
        initialRequest,
        source,
        options.reference.binding,
        fixture,
        sample,
        placements,
        samplePlacement,
        requestSignal,
      );
    }
    let buttons = prepareFashionCraftButtons(fixture, request);
    const quilt = prepareQuiltRelief(fixture, request);
    if (quilt)
      request = { ...request, options: { ...request.options, quiltingPaddingMm: quilt.paddingMm } };
    const preparedThread = prepareTopstitches(
      stitchPattern ? unfoldShirtForFitting(stitchPattern) : fixture,
      request,
    );
    const threadStitches = displayStitchRanges(preparedThread, request.panels);
    const edgeStart = threadStitches.find((r) => r.edge)?.segmentOffset;
    // Zip graphics originate on the authored chart, even when sewing rebuilds that chart’s mesh.
    const zipMaterialChart = request;
    let attachZip = (anchor: FashionCraftAttachment) => anchor;
    const remapZip = (next: (anchor: FashionCraftAttachment) => FashionCraftAttachment) => {
      const previous = attachZip;
      attachZip = (anchor) => next(previous(anchor));
    };
    const reinforcementLines = (fixture.authoredPatternMarks ?? []).flatMap((mark) => {
      const spec = mark.reinforcement;
      if (!spec || spec.kind === 'Interfacing band') return [];
      const outline = reinforcementShape(fixture, mark.pieceId, spec, markPath(fixture, mark));
      const anchors = [...outline, outline[0]!].flatMap(({ x, y }) => {
        try {
          return [fashionCraftAttachment(request, mark.pieceId, [x / 1000, y / 1000])];
        } catch {
          return [];
        }
      });
      const color = Number.parseInt(spec.color.slice(1), 16);
      return anchors.slice(1).map((b, index) => ({ a: anchors[index]!, b, color }));
    });
    const attachmentAt = (pieceId: string, point: { x: number; y: number }) =>
      fashionCraftAttachment(request, pieceId, [point.x / 1000, point.y / 1000]);
    let labels = (fixture.authoredPatternMarks ?? []).flatMap((mark) => {
      const label = mark.garmentLabel;
      const at = label && markPath(fixture, mark)[0];
      if (!label || !at) return [];
      try {
        return [
          {
            id: mark.id,
            name: label.kind,
            words: label.words,
            color: label.color,
            stitch: label.stitch,
            ratio: label.widthMm / label.heightMm,
            widthM: label.widthMm / 1000,
            heightM: label.heightMm / 1000,
            turn: label.turn,
            anchors: (label.stitch === 'Thread loop' ? [at] : labelCorners(label, at)).map(
              (point) => attachmentAt(mark.pieceId, point),
            ),
          },
        ];
      } catch {
        return [];
      }
    });
    const hardware = (fixture.authoredPatternMarks ?? []).flatMap((mark) => {
      if (!mark.hardware) return [];
      const point = markPath(fixture, mark)[0];
      if (!point) return [];
      const anchor = attachmentAt(mark.pieceId, point);
      return [
        {
          id: 'hardware:' + mark.id,
          anchor,
          radiusM: mark.hardware.sizeMm / 2000,
          color: Number.parseInt(mark.hardware.color.slice(1), 16),
          style:
            hardwareIsTape(mark.hardware) ||
            ['Hook and eye', 'Trouser hook', 'Buckle', 'Slider'].includes(mark.hardware.kind)
              ? 'toggle'
              : 'hardware',
        },
      ];
    });
    const laceAnchors = (fixture.authoredPatternMarks ?? []).flatMap(({ lacing }) => {
      if (!lacing) return [];
      const [a, b] = lacingRoutes(fixture, lacing);
      const aAnchors = a.map((point) => attachmentAt(lacing.a.pieceId, point));
      const bAnchors = b.map((point) => attachmentAt(lacing.b.pieceId, point));
      const color = Number.parseInt(lacing.color.slice(1), 16);
      hardware.push(
        ...[...aAnchors, ...bAnchors].map((anchor, index) => ({
          id: 'eyelet:' + index,
          anchor,
          color: 0x777572,
          radiusM: lacing.diameterMm / 2000,
          style: 'hardware',
        })),
      );
      return lacingRungs(lacing).map(([i, j]) => ({ a: aAnchors[i]!, b: bAnchors[j]!, color }));
    });
    let markers = hardware.map(({ id, anchor, color, radiusM, style }) => ({
      id,
      anchor,
      color,
      radiusM,
      style,
    }));
    laceAnchors.push(...reinforcementLines);
    let thread = [...preparedThread.anchors, ...laceAnchors.flatMap(({ a, b }) => [a, b])];
    const threadColors = Uint32Array.from([
      ...preparedThread.colors,
      ...laceAnchors.flatMap(({ color }) => [color, color]),
    ]);
    const closures =
      options.buttoned === false
        ? []
        : buttons
            .filter((button) => isFastenerClosed(true, options.unfastened, button))
            .map(({ id, a, b }) => ({ id, a, b }));
    const closedButtons = new Set(closures.map(({ id }) => id));
    // Placement affects where sewing starts. It cannot remove a saved seam.
    const facingTacks = prepareFashionCraftCollarFacing(fixture, request);
    const layerTacks = prepareFashionCraftLayerTacks(fixture, request);
    let scene: FashionCraftFinishedScene = { ...request, closures, facingTacks, layerTacks };
    const heldBacking =
      fixture.layerGuides?.flatMap(({ b, holdBacking }) => (holdBacking ? [b.pieceId] : [])) ?? [];
    const stagedShell =
      fixture.layerGuides?.flatMap(({ a, stageA }) => (stageA ? [a.pieceId] : [])) ?? [];
    scene = {
      ...scene,
      options: {
        ...scene.options,
        ...(stagedShell.length && {
          stagePanelsUntilFirstSeam: [
            ...new Set([...(scene.options?.stagePanelsUntilFirstSeam ?? []), ...stagedShell]),
          ],
        }),
        ...((heldBacking.length || fixture.authoredLayers?.length) && {
          holdPanelsUntilFirstSeam: [
            ...new Set([
              ...(scene.options?.holdPanelsUntilFirstSeam ?? []),
              ...(fixture.authoredLayers ?? []).map(({ pieceId }) => pieceId),
              ...heldBacking,
            ]),
          ],
        }),
      },
    };
    request = scene;
    const detailed = denseFittingMesh();
    const pieceSizes = fixture.meshByPiece;
    let subdivisionParent: FashionCraftFinishedScene | undefined;
    let joints: FashionCraftFinishedScene['closures'] = buttons.map(({ id, a, b }) => ({
      id,
      a,
      b,
    }));
    if (detailed || pieceSizes?.size) {
      // Build from this project's seam lines, placement and attachments,
      // including on the very first Play. denseSceneOf caches matching inputs.
      if (quilt && detailed) throw new Error('Quilting needs the fast mesh.');
      console.info(`[dense] pattern scene ready in ${(performance.now() - askedAt).toFixed(0)} ms`);
      // Opening a button releases a constraint. Its material points
      // still exist on the cloth and must stay in the remeshing input.
      const hasOpen = closures.length !== buttons.length;
      const pattern = hasOpen ? { ...scene, closures: joints } : scene;
      let dense: FashionCraftInput = detailed
        ? await denseSceneOf(foldChainsForBuild(pattern), detailedTarget(pattern), requestSignal)
        : pattern;
      // Levels are editor settings and can change without a change of cut.
      dense = {
        ...withPatternCloth(dense, request),
        layerLevels: request.layerLevels,
        ironPresses: request.ironPresses,
        pieceHolds: request.pieceHolds,
      };
      if (request.fabric) dense = { ...dense, fabric: request.fabric };
      // fold lines are drawn in the pattern's flat chart, not on vertices: they fold any mesh of it
      // the browser folds by the pattern's path; the builder's chains (or none) are the mesh's
      if (request.foldLines?.length) dense = { ...dense, foldLines: request.foldLines };
      if (pieceSizes?.size) {
        try {
          const base = dense as FashionCraftFinishedScene;
          const loaded = fasteningMeshSizes(base, pieceSizes);
          // A staged seam or rail needs its own contact history throughout
          // assembly. Keep its bearing faces intact as in the original solve.
          const transfer =
            loaded.size &&
            options.engine === 'gpu' &&
            base.foldLines?.some((l) => l.preFold && l.angle) &&
            !base.layerTacks?.some((t) => t.afterOperation !== undefined) &&
            !base.zipperRails?.length &&
            !sheetSewingLayers(fixture, base, placements)?.length;
          // Fast sews on the pattern mesh. Detailed keeps the selected
          // resolution during sewing except directly under fastenings.
          const initial =
            transfer && !detailed
              ? base
              : await refinePieces(foldChainsForBuild(base), pieceSizes, requestSignal);
          const parent = fasteningFans({ ...initial, foldLines: base.foldLines });
          dense = parent;
          if (transfer) {
            const refined = await refinePieces(
              foldChainsForBuild(parent),
              detailed ? loaded : pieceSizes,
              requestSignal,
              true,
            );
            if (refined.vertices.length > parent.vertices.length) {
              const active = parent.closures.filter(({ id }) => closedButtons.has(id));
              subdivisionParent = { ...parent, closures: active };
              dense = { ...refined, foldLines: base.foldLines };
            }
          }
          console.info(`[dense] piece mesh: ${dense.vertices.length} vertices`);
        } catch (reason) {
          if (requestSignal?.aborted) throw reason;
          dense = fasteningFans(dense as FashionCraftFinishedScene);
          const detail = reason instanceof Error ? reason.message : 'check mesh settings';
          window.dispatchEvent(new CustomEvent('cloth-iron-warning', { detail }));
        }
      } else dense = fasteningFans(dense as FashionCraftFinishedScene);
      if (hasOpen) {
        const refined = dense as FashionCraftFinishedScene;
        joints = refined.closures;
        const active = refined.closures.filter(({ id }) => closedButtons.has(id));
        if (active.length !== closures.length)
          throw Error('Missing fastening on the refined mesh.');
        scene = { ...refined, closures: active };
        dense = scene;
      }
      const remap = denseAttachment(request, dense);
      buttons = buttons.map((button) => ({ ...button, a: remap(button.a), b: remap(button.b) }));
      thread = thread.map(remap);
      labels = labels.map((label) => ({ ...label, anchors: label.anchors.map(remap) }));
      markers = markers.map((trim) => ({ ...trim, anchor: remap(trim.anchor) }));
      remapZip(remap);
      request = dense;
      scene = dense as typeof scene;
    }
    function bindZipGraphics(sections: ShirtFixture) {
      const markers = prepareFashionCraftZippers(sections, zipMaterialChart);
      const station = (entry: (typeof markers)[number]['at']) => ({
        ...entry,
        anchor: attachZip(entry.anchor),
      });
      return {
        hardware: markers.map(({ at, path, ...handle }) => ({
          ...handle,
          at: station(at),
          path: path.map(station),
        })),
        surfaces: remapFashionCraftZipSurfaces(
          prepareFashionCraftZipSurfaces(sections, zipMaterialChart),
          attachZip,
        ),
      };
    }
    const mountedZips = bindZipGraphics(fixture);
    const stitchFaces = prepareStitchFaces(thread, preparedThread.ranges, request.panels);
    let zippers = mountedZips.hardware;
    let zipSurfaces = mountedZips.surfaces;
    const fabricView = displayFabric(options.drapeFabric, request.options?.panelFabrics, fixture);
    let activeVertices = request.lateCloth?.baseVertexCount ?? request.vertices.length;
    let preview = preparePreviewChart(fixture, request, activeVertices, fabricView);
    // The clean surface follows the original native cloth, while DXF and 2D
    // retain the cut perimeter, allowances and other manufacturing markings.
    const sewingRings = new Map<string, readonly NetChartPoint[]>();
    const cleanSource =
      fixture.sha256 === draftMWorkspaceSha256 &&
      !fixture.authoredHems?.size &&
      !fixture.authoredFinishes?.size &&
      (fixture.authoredAllowances?.size ?? 0) === 0;
    if (cleanSource) {
      for (const { pieceId } of fixture.pieces) {
        const contour = shirtStitchingContour(fixture, pieceId);
        if (contour?.length)
          sewingRings.set(
            pieceId,
            contour.map(({ x, y }) => [x * 0.001, y * 0.001]),
          );
      }
    }
    const usesCutConstruction = fixture.seams.some(
      ({ stitchOn, zipper }) => stitchOn === 'cut' || zipper,
    );
    const acceptedSeams = new Map(fixture.seams.map((seam) => [seam.id, seam]));
    const sleeveIds = referenceSleeves(binding);
    const assemblySeams = request.seams.flatMap((seam): AssemblySeam[] => {
      const source = acceptedSeams.get(seam.id);
      if (!source || source.zipper || source.stitchOn === 'cut') return [];
      const pieceA = source.sideA.pieceId;
      const pieceB = source.sideB.pieceId;
      if (pieceA === pieceB && !sleeveIds.has(pieceA)) return [];
      // The rails adapter also verifies these same-piece rails have no overlap in 2D.
      return [{ ...seam, kind: pieceA === pieceB ? 'underarm' : 'assembly' }];
    });
    function cleanPreview(count: number) {
      if (options.engine === 'gpu' && !request.artworkFold && count === request.vertices.length) {
        const sewn = request.seams.filter(({ id }) => {
          const seam = acceptedSeams.get(id);
          return seam && !seam.zipper;
        });
        if (sewn.length) {
          const paths = seamRuns(request.triangles, count, sewn);
          const fastened = new Set<number>();
          for (const { id, a, b } of buttons) {
            if (!closedButtons.has(id)) continue;
            for (const { vertices, weights } of [a, b])
              vertices.forEach((v, i) => {
                if (weights[i]! > 0) fastened.add(v);
              });
          }
          const mesh = prepareSewnDisplay(
            request,
            preview.corners,
            sewn,
            paths,
            fastened,
            preview.ranges,
          );
          return { mesh, ...prepareNetArtwork(fixture, mesh, fabricView) };
        }
      }
      if (
        sewingRings.size === 0 ||
        sewingRings.size !== fixture.pieces.length ||
        usesCutConstruction
      )
        return;
      const mesh = prepareFashionCraftNetPreview(request, count, sewingRings, assemblySeams);
      return { mesh, ...prepareNetArtwork(fixture, mesh, fabricView) };
    }
    let net = cleanPreview(activeVertices);
    const fitMapSampler = () =>
      prepareShirtFitMap(
        request.vertices,
        net?.mesh.corners ?? preview.corners,
        net?.mesh.sourceHit,
      );
    let sampleFitMap = fitMapSampler();
    let weldActivation: WeldActivation = { phase: 'placement' };
    let activeThroughOperation = -Infinity;
    let lastSewingOperation = -Infinity;
    const latestOperation = Math.max(...request.seams.map(({ operation }) => operation));
    function updatePreview(count: number) {
      if (count === activeVertices) return;
      if (count < activeVertices || count > request.vertices.length)
        throw new Error('The local runner returned invalid folded cloth topology.');
      activeVertices = count;
      preview = preparePreviewChart(fixture, request, count, fabricView);
      net = cleanPreview(count);
      sampleFitMap = fitMapSampler();
      geometry.setIndex(new BufferAttribute(preview.corners, 1));
      options.onArtworkChart?.((net ?? preview).artwork);
    }
    const stagedLayerTacks = scene.layerTacks.filter(
      ({ afterOperation }) => afterOperation !== undefined,
    ).length;
    let pairs = orderedSeamPairs(request);
    let visualSeams = request.seams;
    const registeredRails =
      engine.wireName === 'fashioncraft-vbd-ogc' ? request.zipperRails ?? [] : [];
    const baseVertexCount = request.lateCloth?.baseVertexCount ?? request.vertices.length;
    const alteredGroups = new Set(
      registeredRails.flatMap((rail) =>
        rail.pairs.some(([a, b]) => a >= baseVertexCount || b >= baseVertexCount) ||
        request.seams.some(
          (seam) =>
            ownsZipperRun(rail.id, seam.id) &&
            !rail.pairs.some(
              (_, from) =>
                from + seam.pairs.length <= rail.pairs.length &&
                seam.pairs.every(([a, b], offset) => {
                  const pair = rail.pairs[from + offset]!;
                  return pair[0] === a && pair[1] === b;
                }),
            ),
        )
          ? [rail.group]
          : [],
      ),
    );
    const nativeRails = registeredRails.filter(({ group }) => !alteredGroups.has(group));
    const layeredSeamOperations = new Set([
      ...(request.options?.contactSewingOperations ?? []),
      ...(request.options?.contactLapSewingOperations ?? []),
    ]);
    const fittedSeams = new Map([
      ...request.seams.map(({ id, pairs }) => [id, pairs] as const),
      ...nativeRails.map(({ id, pairs }) => [id, pairs] as const),
    ]);
    geometry.setIndex(new BufferAttribute(preview.corners, 1));
    options.onArtworkChart?.((net ?? preview).artwork);
    if (!isCurrent()) throw bodyChangedError;

    const fitPayload = {
      ...scene,
      subdivisionParent: subdivisionParent && {
        ...subdivisionParent,
        body: undefined,
        options: request.options,
        panels: options.materialId
          ? subdivisionParent.panels.map((panel) => ({ ...panel, material: options.materialId }))
          : subdivisionParent.panels,
      },
      priorClosures:
        import.meta.env.DEV &&
        options.engine === 'gpu' &&
        new URLSearchParams(globalThis.location?.search).get('fitRelease') === 'replay'
          ? beforeRelease(buttons, joints, scene.closures, options.unfastened)
          : undefined,
      buttonHeads:
        import.meta.env.DEV &&
        options.engine === 'gpu' &&
        new URLSearchParams(globalThis.location?.search).get('fitHeads') === 'open'
          ? closedHeadSizes(
              buttons.map(({ id, radiusM, finish }) => ({
                // Plain pattern marks use the same head and stitch as the screen.
                id,
                diameterMm: radiusM * 2000,
                finish: finish ?? initialButtonSettings.finish,
              })),
              new Set(buttons.map((b) => b.id)),
            ).map((head) => {
              const { a, b } = buttons.find((button) => button.id === head.id)!;
              return { ...head, a, b };
            })
          : undefined,
      sewingLayers:
        options.engine === 'gpu' ? sheetSewingLayers(fixture, scene, placements) : undefined,
      zipperRails: nativeRails.map(({ group, id, operation, pairs }) => ({
        group,
        id,
        operation,
        pairs,
      })),
      options: request.options,
      panels: options.materialId
        ? request.panels.map((panel) => ({ ...panel, material: options.materialId }))
        : request.panels,
    };
    const fitBody = JSON.stringify(fitPayload);
    if (wasmFitCheckEnabled() && options.engine === 'fashioncraft') void runWasmFitCheck(fitBody);
    let fitStream: ReadableStream<Uint8Array>;
    let sessionId: string;
    let nativePlayback: boolean;
    let sendCommands: (commands: readonly unknown[], signal: AbortSignal) => Promise<void>;
    let setNativePaused: (paused: boolean) => Promise<void>;
    if (options.engine === 'fashioncraft') {
      const response = startFashionCraftBrowserFit(fitPayload, requestSignal);
      fitStream = response.body;
      sessionId = response.sessionId;
      nativePlayback = true;
      sendCommands = (commands, commandSignal) =>
        sendFashionCraftBrowserCommands(sessionId, commands, commandSignal);
      setNativePaused = (paused) => setFashionCraftBrowserPaused(sessionId, paused, requestSignal);
    } else {
      const fitUrl = new URL('./fashioncraft/fit?interactive=1', window.location.href);
      fitUrl.searchParams.set('solver', options.engine);
      const response = await fittingFetch(fitUrl, {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'omit',
        redirect: 'error',
        headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
        body: fitBody,
        signal: requestSignal,
      });
      if (!response.ok)
        throw await localFailure(
          response,
          `Browser ${engine.label} request failed (${response.status}).`,
        );
      if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson'))
        throw new Error(`The browser ${engine.label} runner did not return a frame stream.`);
      const openedSession = response.headers.get('X-Lekalo-Fitting-Session');
      if (!openedSession)
        throw new Error(`The browser ${engine.label} runner did not open a drag session.`);
      fitStream = response.body;
      sessionId = openedSession;
      nativePlayback = response.headers.get('X-Lekalo-Fitting-Playback') === '1';
      const grabUrl = new URL('./fashioncraft/grab', window.location.href);
      const playbackUrl = new URL('./fashioncraft/playback', window.location.href);
      sendCommands = async (commands, commandSignal) => {
        const result = await fittingFetch(grabUrl, {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'omit',
          redirect: 'error',
          signal: commandSignal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, commands }),
        });
        if (result.status !== 204)
          throw await localFailure(result, 'Fitting interaction is unavailable.');
      };
      setNativePaused = async (paused) => {
        const result = await fittingFetch(playbackUrl, {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'omit',
          redirect: 'error',
          signal: requestSignal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, paused }),
        });
        if (result.status !== 204)
          throw await localFailure(result, 'Fitting playback is unavailable.');
      };
    }

    reader = fitStream.getReader();
    const vertexCount = request.vertices.length;
    let latestIndexed: Float32Array | undefined;
    let latestDisplay: Float32Array | undefined;
    const interaction = createClothGrab({
      sessionId,
      sendCommands,
      // This assembled garment can keep settling after its initial fit. Stop only when quiet
      // or when the user aborts or changes the live fitting session.
      settleFrameLimit: request.options?.assemblyFrontPanels ? undefined : maximumSettleFrames,
      signal: requestSignal,
      isCurrent,
      getPositions: () => latestIndexed,
      onDragChange: options.onDragChange,
      pick: (ray, triangleIndex) => {
        if (net && latestDisplay && latestIndexed) {
          const hit = pickClothPoint(ray, latestDisplay, net.mesh.corners, triangleIndex);
          if (!hit) return null;
          const { vertices, weights } = net.mesh.sourceHit(hit.triangleOffset, hit.weights);
          const sourcePosition = latestIndexed;
          const sample = (axis: number) =>
            vertices.reduce(
              (sum, vertex, corner) => sum + sourcePosition[vertex * 3 + axis]! * weights[corner]!,
              0,
            );
          const sourceTarget: Point3 = [sample(0), sample(1), sample(2)];
          return { ...hit, vertices, weights, sourceTarget };
        }
        return latestIndexed
          ? pickClothPoint(ray, latestIndexed, preview.corners, triangleIndex)
          : null;
      },
      onFailure: (error) => lostInteraction.abort(error),
    });
    live = interaction;
    let started = false;
    let liveZips = false;
    let liveFreeze = false;
    const frozenPieces = new Set<string>();
    const frozenDisplay = new Map<string, Float32Array>();
    let liveZipContact = false;
    let requestedPause = false;
    let nativePaused = false;
    let nativeCommand = Promise.resolve();
    function queueNativePause(paused: boolean) {
      const command = nativeCommand.then(async () => {
        if (nativePaused === paused) return;
        await setNativePaused(paused);
        nativePaused = paused;
      });
      nativeCommand = command.catch(() => undefined);
      return command;
    }
    const setPlaybackPaused = async (paused: boolean) => {
      requestSignal.throwIfAborted();
      const previousPause = requestedPause;
      requestedPause = paused;
      try {
        if (final) {
          interaction.setPaused(paused);
          await queueNativePause(false);
        } else {
          await queueNativePause(paused);
        }
      } catch (error) {
        requestedPause = previousPause;
        if (final) interaction.setPaused(previousPause);
        throw error;
      }
    };
    if (nativePlayback) options.onPlayback?.(setPlaybackPaused);
    let lastStep = -1;

    const freezePiece: NonNullable<ShirtClothFrame['freezePiece']> = (pieceId, frozen) => {
      const panels = request.panels.filter(
        (panel) => (panel.sourcePieceId ?? panel.id) === pieceId,
      );
      if (!liveFreeze || !final || !panels.length)
        return Promise.reject(new Error('This piece is unavailable in the live fitting.'));
      return interaction.edit(
        { type: 'freeze', panels: panels.map(({ id }) => id), frozen },
        () => {
          if (frozen) {
            frozenPieces.add(pieceId);
            if (latestDisplay) for (const { id } of panels) frozenDisplay.set(id, latestDisplay);
          } else {
            frozenPieces.delete(pieceId);
            for (const { id } of panels) frozenDisplay.delete(id);
          }
        },
      );
    };

    const updateZipper: NonNullable<ShirtClothFrame['updateZipper']> = (group, values) => {
      if (!liveZips || !final) return;
      const rails = nativeRails.filter((rail) => rail.group === group);
      if (
        !rails.length ||
        (!liveZipContact && rails.some(({ operation }) => layeredSeamOperations.has(operation)))
      )
        return;
      const changed = fixture.seams.flatMap((seam) =>
        seam.zipper?.group === group ? [{ ...seam, zipper: { ...seam.zipper, ...values } }] : [],
      );
      const zipById = new Map(changed.map(({ id, zipper }) => [id, zipper]));
      const updates = rails.map((rail) => {
        // Casing joins use the setting on their owning physical seam.
        const id = rail.endpoint === undefined ? rail.id : rail.id.split(':casing:')[0]!;
        const zip = zipById.get(id);
        if (!zip) throw new Error('The fitted zipper path could not be found.');
        const runs = zipperRailRuns(rail, zip).map(({ from, to, metrics }) => ({
          from,
          to,
          ...(metrics ? { chainMetrics: metrics } : {}),
        }));
        return { rail, zip, runs };
      });
      const sections = { ...fixture, seams: changed };
      const { hardware: nextHardware, surfaces: nextSurfaces } = bindZipGraphics(sections);
      const removed = (id: string) => rails.some((rail) => ownsZipperRun(rail.id, id));
      const nextSeams = [
        ...visualSeams.filter(({ id }) => !removed(id)),
        ...updates.flatMap(({ rail, zip }) => zipperRailSeams(rail, zip)),
      ];
      return interaction.edit(
        {
          type: 'zip',
          group,
          rails: updates.map(({ rail, runs }) => ({ id: rail.id, runs })),
        },
        () => {
          visualSeams = nextSeams;
          pairs = orderedSeamPairs({ ...request, seams: visualSeams });
          zippers = [...zippers.filter(({ id }) => id.split(':')[1] !== group), ...nextHardware];
          zipSurfaces = [
            ...zipSurfaces.filter(({ surface }) => surface.zipperId !== group),
            ...nextSurfaces,
          ];
        },
      );
    };

    let nearestBody: ReturnType<typeof nearestBodyVertex> | undefined;
    let stoppedAtLimit = false;
    // Cloth wholly below the mannequin's soles touches nothing and only falls. Stop with the
    // pieces named, instead of spending the step budget on empty frames.
    let fallLimitY: number | undefined;
    let clearance: BodyClearance | undefined;
    const publish = (
      record: StreamRecord,
      step: number,
      status: string,
      indexed = readPositions(record.positions, vertexCount),
    ) => {
      const { corners, ranges, cottonWeaveUvInDrawOrder, patternPositionsMm } = net
        ? {
            corners: net.mesh.corners,
            ranges: net.ranges,
            cottonWeaveUvInDrawOrder: net.cottonWeaveUvInDrawOrder,
            patternPositionsMm: net.patternPositionsMm,
          }
        : preview;
      const maximumSeamGapMm = gapMillimeters(record.maxSeamGapM);
      geometry.setAttribute('position', new BufferAttribute(indexed, 3));
      geometry.computeVertexNormals();
      const indexedNormals = geometry.getAttribute('normal');
      const liftNormals = sewnLiftNormals(
        indexedNormals,
        vertexCount,
        visualSeams,
        request.triangles,
      );
      // the display lift for each vertex: along its normal, away from the nearest body vertex
      nearestBody ??= nearestBodyVertex(request.body);
      const liftSide = new Float32Array(vertexCount);
      const liftWeight = new Float32Array(vertexCount);
      const mesh = net?.mesh;
      if (DISPLAY_LIFT_M)
        for (let vertex = 0; vertex < vertexCount; vertex++) {
          const at = vertex * 3;
          const body = nearestBody(indexed[at]!, indexed[at + 1]!, indexed[at + 2]!);
          if (!body) continue;
          // full lift unless the normal is within ~20° of edge-on to the way off the body: there it
          // fades to nothing, so the two sides of a fold do not split apart
          let along = 0;
          let off = 0;
          for (let k = 0; k < 3; k++) {
            const away = indexed[at + k]! - body[k]!;
            along += away * liftNormals[vertex * 3 + k]!;
            off += away * away;
          }
          const distance = Math.sqrt(off);
          liftSide[vertex] = distance > 0 ? Math.max(-1, Math.min(1, (3 * along) / distance)) : 0;
          liftWeight[vertex] = displayLiftWeight(distance);
        }
      if (mesh && 'limitEdgeLift' in mesh)
        mesh.limitEdgeLift(
          liftNormals,
          liftSide,
          DISPLAY_LIFT_M,
          (request.fabric?.thicknessMm ?? 0) * 0.001,
        );
      const foldLift =
        mesh && 'foldLift' in mesh
          ? mesh.foldLift(liftNormals, liftSide, DISPLAY_LIFT_M)
          : undefined;
      const lifted = (vertex: number, axis: number) =>
        indexed[vertex * 3 + axis]! +
        (quilt?.reliefM[vertex] ?? 0) * indexedNormals.getComponent(vertex, axis) +
        // Apply this reduction after the fold and closure limits to keep their bounds.
        liftWeight[vertex]! *
          (foldLift?.[vertex * 3 + axis] ??
            DISPLAY_LIFT_M * liftSide[vertex]! * liftNormals[vertex * 3 + axis]!);
      // where a lifted face still cuts the body, its vertices are raised until it clears
      clearance ??= bodyClearance(request.body);
      const raise = DISPLAY_LIFT_M
        ? clearance(
            Float32Array.from({ length: indexed.length }, (_, at) =>
              lifted(Math.floor(at / 3), at % 3),
            ),
            request.triangles,
            liftNormals,
            visualSeams,
            liftSide,
          )
        : undefined;
      const sample = (vertex: number, axis: number) =>
        lifted(vertex, axis) + (raise?.[vertex] ?? 0) * liftNormals[vertex * 3 + axis]!;
      // The GPU stream calls even its first, still widely separated pieces "drape".
      // Wait until sewing has brought the edges together before sharing their points.
      const surface =
        mesh &&
        ('draw' in mesh
          ? mesh.draw(
              sample,
              (v, k) => indexedNormals.getComponent(v, k),
              Boolean(final) || maximumSeamGapMm <= DISPLAY_LIFT_M * 1000,
            )
          : mesh.render(sample, weldActivation, frozenDisplay));
      const normalCorners = surface && 'normalCorners' in surface ? surface.normalCorners : corners;
      if (mesh && 'limitSeamStretch' in mesh && surface && !quilt)
        mesh.limitSeamStretch(surface.positions, indexed, DISPLAY_LIFT_M, nearestBody, raise);
      latestDisplay = surface?.positions;
      const positionsM = new Float32Array(corners.length * 3);
      const normals = new Float32Array(positionsM.length);
      for (const [corner, vertex] of corners.entries()) {
        const out = corner * 3;
        const source = vertex * 3;
        const normalSource = normalCorners[corner]! * 3;
        for (let k = 0; k < 3; k++) {
          positionsM[out + k] = surface ? surface.positions[source + k]! : sample(vertex, k);
          normals[out + k] = surface
            ? surface.normals[normalSource + k]!
            : indexedNormals.getComponent(vertex, k);
        }
      }
      // buttons sit on the cloth as drawn, its display lift included
      let drawnPositions: Float32Array | undefined;
      const drawn = () =>
        (drawnPositions ??= Float32Array.from({ length: indexed.length }, (_, at) =>
          sample(Math.floor(at / 3), at % 3),
        ));
      latestIndexed = indexed;
      lastStep = step;
      const edgeThreadNormals =
        edgeStart === undefined
          ? undefined
          : new Float32Array((preparedThread.anchors.length / 2) * 3);
      lastFrame = {
        positionsM,
        normals,
        seamDistancesM: surface && 'seamDistancesM' in surface ? surface.seamDistancesM : undefined,
        cottonWeaveUvInDrawOrder,
        patternPositionsMm,
        frameNumber: step,
        fitMapValues: final ? sampleFitMap(indexed, record.contactPressurePa) : undefined,
        ranges,
        isCurrent,
        showBackside: true,
        // Keep an active drag alive. New grabs need a confirmed resting frame.
        grab:
          final && !stoppedAtLimit && (status === 'Cloth at rest' || status === 'Dragging cloth')
            ? interaction.grab
            : undefined,
        freezePiece: final && liveFreeze ? freezePiece : undefined,
        frozenPieces: frozenPieces.size ? new Set(frozenPieces) : undefined,
        updateZipper: final && liveZips ? updateZipper : undefined,
        zippers: projectFashionCraftZipSurfaces(zipSurfaces, indexed, (vertex, axis) =>
          indexedNormals.getComponent(vertex, axis),
        ),
        buttons: [
          ...fashionCraftButtonMarkers(
            buttons,
            surface && 'normalCorners' in surface ? surface.positions : drawn(),
            closedButtons,
            (vertex, axis) =>
              surface && 'normalCorners' in surface
                ? surface.normals[vertex * 3 + axis]!
                : indexedNormals.getComponent(vertex, axis),
            { positionsM, patternPositionsMm, ranges, nearestBody },
          ),
          ...projectZipperHandles(zippers, indexed, (vertex, axis) =>
            indexedNormals.getComponent(vertex, axis),
          ),
          ...markers.flatMap(({ anchor: { vertices, weights }, ...trim }) => {
            if (vertices.some((vertex) => vertex * 3 >= indexed.length)) return [];
            const read = (sample: (vertex: number, axis: number) => number) => {
              const at = (axis: number) =>
                vertices.reduce(
                  (sum, vertex, corner) => sum + weights[corner]! * sample(vertex, axis),
                  0,
                );
              return [at(0), at(1), at(2)] as const;
            };
            return [
              {
                ...trim,
                positionM: read((vertex, axis) => indexed[vertex * 3 + axis]!),
                normal: read((vertex, axis) => indexedNormals.getComponent(vertex, axis)),
              },
            ];
          }),
        ],
        labels: labels.flatMap<MeasurementSurfaceClothLabelV1>(
          ({ anchors, widthM, heightM, turn, ...label }) => {
            if (
              anchors.some(({ vertices }) =>
                vertices.some((vertex) => vertex * 3 >= indexed.length),
              )
            )
              return [];
            const offset =
              label.name === 'Woven patch' ||
              label.name === 'Hang tag' ||
              label.name === 'Flag label'
                ? 0.0012
                : -0.0012;
            const project = (
              { vertices, weights }: (typeof anchors)[number],
              axis: number,
              rise = offset,
            ) =>
              vertices.reduce(
                (sum, vertex, corner) =>
                  sum +
                  weights[corner]! *
                    (indexed[vertex * 3 + axis]! +
                      rise * indexedNormals.getComponent(vertex, axis)),
                0,
              );
            if (label.stitch === 'Thread loop') {
              const attachment = anchors[0]!;
              const anchor = new Vector3(
                project(attachment, 0),
                project(attachment, 1),
                project(attachment, 2),
              );
              const out = new Vector3(
                ...([0, 1, 2].map(
                  (axis) =>
                    (project(attachment, axis, 0.002) - project(attachment, axis, 0)) / 0.002,
                ) as [number, number, number]),
              );
              if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
              out.normalize();
              const axis = new Vector3(0, 1, 0);
              const across = axis.clone().cross(out);
              if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
              across
                .normalize()
                .applyAxisAngle(axis, (turn * Math.PI) / 180)
                .multiplyScalar(widthM / 2);
              const top = anchor.clone().addScaledVector(out, 0.006).addScaledVector(axis, -0.013);
              const bottom = top.clone().addScaledVector(axis, -heightM);
              const positionsM = Float32Array.from([
                ...bottom.clone().sub(across).toArray(),
                ...bottom.clone().add(across).toArray(),
                ...top.clone().add(across).toArray(),
                ...top.clone().sub(across).toArray(),
              ]);
              const middle = anchor.clone().lerp(top, 0.5).addScaledVector(out, 0.003);
              const loopM = Float32Array.from([
                ...anchor.toArray(),
                ...middle.toArray(),
                ...middle.toArray(),
                ...top.toArray(),
              ]);
              return [{ ...label, positionsM, loopM }];
            }
            const positionsM = Float32Array.from(
              anchors.flatMap((anchor) => [0, 1, 2].map((axis) => project(anchor, axis))),
            );
            return [{ ...label, positionsM }];
          },
        ),
        maximumSeamGapMm,
        stitchVertexCount: preparedThread.anchors.length,
        threadStitches,
        edgeThreadNormals,
        threadColors: thread.length ? threadColors : undefined,
        threadSegmentsM: thread.length
          ? projectTopstitches(
              thread,
              surface && 'normalCorners' in surface ? surface.positions : drawn(),
              (vertex, axis) => indexedNormals.getComponent(vertex, axis),
              stitchFaces?.(liftSide, Boolean(final)),
              edgeThreadNormals,
              edgeStart,
            )
          : undefined,
        seamPairsForOperation: (operationOrder) =>
          expandSeams(indexed, pairs.get(operationOrder) ?? []),
        fittedSeamHeights: (id) => {
          const stations = fittedSeams.get(id);
          const first = stations?.[0];
          const last = stations?.at(-1);
          if (!first || !last) return;
          const height = ([a, b]: readonly [number, number]) =>
            (indexed[a * 3 + 1]! + indexed[b * 3 + 1]!) / 2;
          const start = height(first);
          const end = height(last);
          if (Number.isFinite(start) && Number.isFinite(end)) return [start, end];
        },
      };
      onFrame(
        lastFrame,
        `${status} · frame ${step} · ${maximumSeamGapMm.toFixed(1)} mm max gap${buttonGapLabel(record.maxClosureGapM)}`,
      );
    };

    for await (const record of readRecords(
      reader,
      requestSignal,
      Math.max(64_000, vertexCount * 160),
    )) {
      requestSignal.throwIfAborted();
      if (!isCurrent()) throw bodyChangedError;
      if (record.type === 'error')
        // the solver names faces and vertices of the request: they lead back to its pieces
        throw toAssemblyError(
          typeof record.message === 'string' && record.message.trim()
            ? record.message.trim().slice(0, 420)
            : `The local ${engine.label} fitting stopped.`,
          { panels: fitPayload.panels, triangles: fitPayload.triangles },
        );
      if (final) {
        if (record.type === 'dragError') {
          const error = new Error(
            typeof record.message === 'string' && record.message.trim()
              ? record.message.trim().slice(0, 420)
              : `The local ${engine.label} runner could not move the cloth.`,
          );
          if (interaction.rejectEdit(record.requestId, error)) continue;
          throw error;
        }
        if (
          record.type !== 'dragFrame' ||
          typeof record.step !== 'number' ||
          !Number.isSafeInteger(record.step) ||
          record.step < lastStep ||
          typeof record.active !== 'boolean'
        )
          throw new Error(`${engine.label} returned an invalid live cloth frame.`);
        const { step, active } = record;
        const positions = readPositions(record.positions, vertexCount);
        interaction.acknowledge(
          record.requestId,
          active,
          positions,
          (status) =>
            publish(
              record,
              step,
              stoppedAtLimit && (status === 'Cloth at rest' || status === 'Cloth settling paused')
                ? 'Cloth step limit'
                : status,
              positions,
            ),
          typeof record.resting === 'boolean' ? record.resting : undefined,
          typeof record.follow === 'boolean' ? record.follow : undefined,
        );
        continue;
      }
      if (record.type === 'start') {
        if (
          started ||
          record.vertexCount !== vertexCount ||
          record.engine !== engine.wireName ||
          typeof record.revision !== 'string' ||
          !record.revision
        )
          throw new Error(
            `The frame stream did not confirm ${engine.label} and the requested source topology.`,
          );
        const pinCount = request.options?.pinnedVertices?.length ?? 0;
        const hasPress = Object.keys(request.options?.pressSeams ?? {}).length > 0;
        const quiltedCount = Object.keys(request.options?.quiltingPaddingMm ?? {}).length;
        // The core also binds a personal copy of the drape fabric
        // for every panel with a measured weight.
        const panelFabricCount = request.panels.filter(
          ({ id, arealDensityKgPerM2 }) =>
            request.options?.panelFabrics?.[id] ||
            (request.options?.drapeFabric && arealDensityKgPerM2 !== undefined),
        ).length;
        const interfacedCount = Object.values(request.options?.interfacingCoverage ?? {}).filter(
          (value) => value > 0,
        ).length;
        const chainCount = request.seams.filter(({ chainMetrics }) => chainMetrics).length;
        const hemCount = request.options?.hemCreases?.length ?? 0;
        const elasticSegments =
          request.elasticLines?.reduce((sum, line) => sum + line.vertices.length - 1, 0) ?? 0;

        const pressedAllowanceCount = request.options?.pressedAllowanceCreases?.length ?? 0;
        const allowanceSeatingStations = request.options?.allowanceSeating?.stations.length ?? 0;
        const collarNeedleOperations = request.options?.collarNeedleFollow?.operations ?? [];
        const collarNeedleStations = request.seams.reduce(
          (count, seam) =>
            count + (collarNeedleOperations.includes(seam.operation) ? seam.pairs.length : 0),
          0,
        );
        if (
          (request.lateCloth && record.lateConstruction !== true) ||
          (hemCount && record.hemCreases !== hemCount) ||
          (elasticSegments && record.elasticSegments !== elasticSegments) ||
          (pressedAllowanceCount && record.pressedAllowanceCreases !== pressedAllowanceCount) ||
          (allowanceSeatingStations &&
            record.allowanceSeatingStations !== allowanceSeatingStations) ||
          (collarNeedleStations && record.collarNeedleStations !== collarNeedleStations) ||
          (chainCount && record.chainSeams !== chainCount) ||
          (scene.layerTacks.length && record.layerTacks !== scene.layerTacks.length) ||
          (stagedLayerTacks && record.stagedLayerTacks !== stagedLayerTacks) ||
          (request.options?.collarForming && record.collarForming !== true) ||
          (request.options?.assemblyFrontPanels &&
            !(
              typeof record.assemblySupportPoints === 'number' && record.assemblySupportPoints > 0
            )) ||
          (pinCount && record.pins !== pinCount) ||
          (hasPress && !(typeof record.pressHinges === 'number' && record.pressHinges > 0)) ||
          (interfacedCount && record.interfacedPanels !== interfacedCount) ||
          (panelFabricCount > 0 && record.panelFabricCount !== panelFabricCount) ||
          (engine.wireName === 'fashioncraft-vbd-ogc' &&
            quiltedCount > 0 &&
            record.quiltedPanels !== quiltedCount)
        )
          throw new Error(
            'The active fitting runner does not support a requested seam, pin or finishing operation.',
          );
        liveFreeze = record.freezePanels === true;
        liveZips = nativeRails.length > 0 && record.zipperRails === nativeRails.length;
        liveZipContact = record.zipperContact === true;
        started = true;
        continue;
      }
      if (!started) throw new Error(`${engine.label} sent a frame before confirming its source.`);
      if (record.type === 'done') {
        if (
          lastStep < 0 ||
          activeVertices !== vertexCount ||
          !lastFrame ||
          record.step !== lastStep ||
          typeof record.elapsedMs !== 'number' ||
          !Number.isFinite(record.elapsedMs) ||
          record.elapsedMs < 0
        )
          throw new Error(`The completed ${engine.label} frame was not received.`);
        final = {
          step: lastStep,
          maximumSeamGapMm: gapMillimeters(record.maxSeamGapM),
          elapsedMs: record.elapsedMs,
        };
        // A completed stream can also be the step budget expiring. The saved
        // GPU form distinguishes that case from a physically quiet garment.
        if (options.engine === 'gpu') {
          const { lastClothForm } = await import('./gpu-fit/gpu-fit');
          requestSignal.throwIfAborted();
          stoppedAtLimit = lastClothForm()?.shape.settle.reason === 'step-limit';
        }
        // Once the initial fit ends, pause only the interactive settling loop.
        // Release the native process after any pending pause command has finished.
        if (requestedPause) interaction.setPaused(true);
        if (nativePlayback) await queueNativePause(false);
        weldActivation = { phase: 'done' };
        lastFrame = {
          ...lastFrame,
          fitMapValues: latestIndexed
            ? sampleFitMap(latestIndexed, record.contactPressurePa)
            : undefined,
          grab: undefined,
          freezePiece: liveFreeze ? freezePiece : undefined,
          updateZipper: liveZips ? updateZipper : undefined,
        };
        onFrame(
          lastFrame,
          `Settling cloth · frame ${final.step} · ${final.maximumSeamGapMm.toFixed(1)} mm max gap${buttonGapLabel(record.maxClosureGapM)}`,
        );
        options.onPlayback?.(setPlaybackPaused);
        options.onFitReady?.();
        interaction.startSettling();
        continue;
      }
      const { step, phase, operation } = record;
      if (
        record.type !== 'frame' ||
        typeof step !== 'number' ||
        !Number.isSafeInteger(step) ||
        step <= lastStep ||
        (phase !== 'sewing' &&
          phase !== 'fastening' &&
          phase !== 'drape' &&
          phase !== 'construction') ||
        (operation !== undefined &&
          (typeof operation !== 'number' ||
            !Number.isSafeInteger(operation) ||
            !pairs.has(operation)))
      )
        throw new Error(`The local ${engine.label} runner returned an invalid frame.`);

      if (phase === 'construction') {
        if (
          !request.lateCloth ||
          typeof record.activeVertices !== 'number' ||
          !Number.isSafeInteger(record.activeVertices)
        )
          throw new Error('The folded cloth frame has no active topology.');
        updatePreview(record.activeVertices);
      }
      if (phase === 'drape') {
        activeThroughOperation = latestOperation;
      } else if (typeof operation === 'number' && operation > lastSewingOperation) {
        activeThroughOperation = Math.max(activeThroughOperation, lastSewingOperation);
        lastSewingOperation = operation;
      } else if (phase === 'construction' || phase === 'fastening') {
        activeThroughOperation = Math.max(activeThroughOperation, lastSewingOperation);
      }
      if (Number.isFinite(activeThroughOperation))
        weldActivation = { phase: 'native', activeThroughOperation };
      const status =
        phase === 'construction'
          ? 'Finishing back'
          : phase === 'drape'
            ? 'Draping'
            : phase === 'fastening'
              ? 'Fastening buttons'
              : operation
                ? `Sewing op. ${operation}`
                : 'Sewing';
      const positions = readPositions(record.positions, vertexCount);
      fallLimitY ??= fallenPieceLimitY(request.body.vertices);
      const fallen = fallenPieces(positions, request.panels, fallLimitY, activeVertices);
      if (fallen.length)
        throw fallenPiecesError(fallen, (id) => fixture.pieceDisplayNames.get(id) ?? id);
      publish(record, step, status, positions);
    }
    requestSignal.throwIfAborted();
    throw new Error(
      final
        ? 'The cloth session ended. Simulate again to move the cloth.'
        : `The ${engine.label} frame stream ended before the fitting completed.`,
    );
  } catch (error) {
    sourceSignal.throwIfAborted();
    if (final && lastFrame) {
      const reason = lostInteraction.signal.reason ?? error;
      const message = reason instanceof Error ? reason.message : String(reason);
      onFrame(
        {
          ...lastFrame,
          grab: undefined,
          updateZipper: undefined,
          freezePiece: undefined,
          frozenPieces: undefined,
        },
        message,
      );
      options.onInteractionError?.(message);
      return final;
    }
    throw error;
  } finally {
    live?.dispose();
    lostInteraction.abort();
    unbindBody?.();
    if (reader) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    geometry.dispose();
  }
}
