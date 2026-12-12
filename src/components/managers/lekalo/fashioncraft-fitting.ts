import { collarSourceIds, collarUnitIds } from './collar-unit-ids';
import { prepareDraftMUpperPlacketReturn } from './upper-placket-source';
import { cottonWeaveRepeatMmV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cotton-v1';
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
import {
  prepareFashionCraftPlacketForming,
  retainFashionCraftPlacketContact,
} from './fashioncraft-placket-forming';
import { fashionCraftButtonMarkers, prepareFashionCraftButtons } from './fashioncraft-buttons';
import { labelCorners } from './garment-label';
import { reinforcementShape } from './reinforcement';
import { hardwareIsTape, lacingRoutes, lacingRungs } from './hardware';
import { markPath } from './pattern-marks';
import { casingFace } from './waistband';
import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { unfoldShirtForFitting } from './cut-on-fold';
import { prepareFashionCraftZippers, projectZipperHandles } from './fashioncraft-zippers';
import { prepareFashionCraftZipSurfaces, projectFashionCraftZipSurfaces, remapFashionCraftZipSurfaces } from './fashioncraft-zip-surfaces';
import { prepareTopstitches, projectTopstitches } from './topstitch';
import { prepareQuiltRelief } from './stitch-finish';
import { prepareFashionCraftLayerTacks } from './fashioncraft-layers';
import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import { planAuthoredYoke } from './fashioncraft-authored-yoke';
import { seamChains } from './seam-chain';
import { orientShirtBackForSewing } from './fashioncraft-back-start';
import { balanceFashionCraftBackStart, stageFlatAuthoredYoke } from './fashioncraft-back-balance';
import { prepareFashionCraftYokePresentation } from './fashioncraft-yoke-presentation';
import { prepareFashionCraftYokeTuck } from './fashioncraft-yoke-tuck';
import { prepareFashionCraftSleeveUnderarm } from './fashioncraft-sleeve-underarm';
import { prepareFashionCraftRearArmholeAllowances } from './fashioncraft-rear-cap';
import {
  prepareFashionCraftAuthoredCollar,
  usesLayerAssemblyCollarStart,
} from './fashioncraft-collar-forming';
import {
  prepareFinishedAuthoredBack,
  type FashionCraftFinishedScene,
} from './fashioncraft-finished-back';
import { draftMLowerHem } from './draft-m-lower-hem';
import { deriveDraftMBackAllowanceSeating } from './fashioncraft-back-allowance-seating';
import { areaOf } from 'lib/pattern-import/write/geom';
import { applyShirtReferencePose, shirtReferenceRoles, type ShirtReference } from './shirt-reference';
import { initialFashionCraftPlacements } from './fashioncraft-input';
import {
  prepareFashionCraftCollarFacing,
  prepareFashionCraftCollarRoll,
} from './fashioncraft-collar-facing';
import { prepareFashionCraftInput, zipperRailRuns, zipperRailSeams } from './fashioncraft-input';
import type { FashionCraftArtworkFold, FashionCraftLateCloth } from './fashioncraft-finished-back';
import type { ShirtFixture } from './fixture';
import type { ShirtClothFrame, ShirtPlacement } from './simulation';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { prepareFashionCraftNetPreview } from './fashioncraft-net-preview';
import type { OriginalFoldSeam } from './authoritative-sewing-rails';
import type { NetChartPoint } from './net-chart';
import type { AssemblySeam, WeldActivation } from './net-assembly-weld';
import { shirtStitchingContour } from './sewing';
import { prepareShirtFitMap } from './fit-map-data';

export const SHIRT_FITTING_ENGINES = {
  fashioncraft: { label: 'FashionCraft', wireName: 'fashioncraft-vbd-ogc' },
  seamstress: { label: 'Seamstress', wireName: 'seamstress-core' },
} as const;
export type ShirtFittingEngine = keyof typeof SHIRT_FITTING_ENGINES;

// These marked joins need finishing stitch tension after the whole garment can settle.
// Keep the initial sewing pass compliant so the pieces can approach around the mannequin.
const draftMFinishingStiffness: Readonly<Record<number, number>> = {
  30: 150_000,
  40: 150_000,
  70: 130_000,
  80: 130_000,
  100: 95_000,
  110: 95_000,
  120: 95_000,
  140: 95_000,
  150: 95_000,
  160: 95_000,
  170: 145_000,
  180: 160_000,
  190: 145_000,
};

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

function stageAuthoredTorso(
  scene: FashionCraftFinishedScene,
  binding: ShirtReference,
): FashionCraftFinishedScene {
  const pieceId = (role: ShirtReference[number]['role']) =>
    binding.find((part) => part.role === role)!.pieceId;
  const torso = new Set([
    pieceId('FP_R'),
    pieceId('FP_L'),
    pieceId('BP'),
    pieceId('BP_1'),
    pieceId('BP_2'),
  ]);
  const sleeves = new Set([pieceId('SL_R'), pieceId('SL_L')]);
  const panelFor = (index: number) =>
    scene.panels.find(
      ({ vertexStart, vertexCount }) => index >= vertexStart && index < vertexStart + vertexCount,
    )?.id ?? '';
  const firstUnderarm = Math.min(
    ...scene.seams
      .filter(({ pairs }) =>
        pairs.some(([a, b]) => sleeves.has(panelFor(a)) && panelFor(a) === panelFor(b)),
      )
      .map(({ operation }) => operation),
  );
  const torsoJoined = Math.max(
    ...scene.seams
      .filter(
        ({ operation, pairs }) =>
          operation < firstUnderarm &&
          pairs.every(([a, b]) => torso.has(panelFor(a)) && torso.has(panelFor(b))),
      )
      .map(({ operation }) => operation),
  );
  return {
    ...scene,
    options: {
      ...scene.options,
      assemblyFrontPanels: [pieceId('FP_R'), pieceId('FP_L')],
      ...(scene.lateCloth &&
        Number.isFinite(firstUnderarm) &&
        Number.isFinite(torsoJoined) && {
          lateClothAfterOperation: torsoJoined,
        }),
    },
  };
}

function preparePreviewChart(
  fixture: ShirtFixture,
  input: FashionCraftInput,
  activeVertices = input.vertices.length,
  useCottonWeave = false,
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
      sourceRims.set(mark.pieceId, sourcePieces.get(mark.pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm));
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
      const face = faces.find(({ outline, path, waistband }) =>
        pointInRing(centroid, outline) ||
          (distanceToPolyline(centroid, path, false) <= waistband.widthMm + 1 &&
            !pointInRing(centroid, rim)));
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
  const cottonWeaveUvInDrawOrder = useCottonWeave ? new Float32Array(uvsInDrawOrder.length) : undefined;
  const cottonRepeatsPerM = 1000 / cottonWeaveRepeatMmV1;
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  let corner = 0;
  const ranges = panels.flatMap(({ id, sourcePieceId }, index) => {
    const pieceId = sourcePieceId ?? id;
    const parts = indicesByPanel[index]!;
    if (!parts.size) throw new Error(`FashionCraft panel ${id} has no triangles.`);
    return Array.from(parts, ([waistbandId, indices]) => ({ id, pieceId, waistbandId, indices }));
  }).map(({ id, pieceId, waistbandId, indices }) => {
    const { minX, minY, maxX, maxY } = sourcePieces.get(pieceId)!.cameraMm;
    if (!(maxX > minX && maxY > minY)) throw new Error(`Invalid artwork chart for ${id}.`);
    const triangleOffset = corner / 3;
    const fold = input.artworkFold?.pieceId === id ? input.artworkFold : undefined;
    const grain = (input.options?.panelFabrics?.[id]?.grainDegrees ?? 0) * Math.PI / 180;
    const grainCos = Math.cos(grain);
    const grainSin = Math.sin(grain);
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
        if (cottonWeaveUvInDrawOrder) {
          cottonWeaveUvInDrawOrder[corner * 2] = (x * grainCos + y * grainSin) * cottonRepeatsPerM;
          cottonWeaveUvInDrawOrder[corner * 2 + 1] = (-x * grainSin + y * grainCos) * cottonRepeatsPerM;
        }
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
    return { pieceId, waistbandId, triangleOffset, triangleCount: indices.length / 3 };
  });
  const artwork: ShirtArtworkCutUv = { uvsInDrawOrder, ranges };
  return { corners, artwork, cottonWeaveUvInDrawOrder, patternPositionsMm, ranges: ranges.map((range) => ({ ...range, patternPieceId: range.pieceId, color: 0xe7d9c8 })) };
}

function ownsZipperRun(railId: string, seamId: string) {
  return seamId === railId ||
    (seamId.startsWith(railId + ':zip:') && /^\d+$/.test(seamId.slice(railId.length + 5)));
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
      const { message } = parseRecord(detail);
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
  request: FashionCraftInput,
  net: ReturnType<typeof prepareFashionCraftNetPreview>,
  useCottonWeave: boolean,
) {
  const sources = new Map(fixture.pieces.map(({ pieceId, cameraMm }) => [pieceId, cameraMm]));
  const uvsInDrawOrder = new Float32Array(net.corners.length * 2);
  const patternPositionsMm = new Float32Array(uvsInDrawOrder.length);
  const cottonWeaveUvInDrawOrder = useCottonWeave ? new Float32Array(uvsInDrawOrder.length) : undefined;
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  const cottonRepeatsPerM = 1000 / cottonWeaveRepeatMmV1;
  const ranges = net.ranges.map(({ panelId, pieceId, triangleOffset, triangleCount }) => {
    const { minX, minY, maxX, maxY } = sources.get(pieceId)!;
    const grain = (request.options?.panelFabrics?.[panelId]?.grainDegrees ?? 0) * Math.PI / 180;
    const cosine = Math.cos(grain);
    const sine = Math.sin(grain);
    for (let i = triangleOffset * 3; i < (triangleOffset + triangleCount) * 3; i++) {
      const vertex = net.corners[i]!;
      const [x, y] = net.flat(vertex);
      patternPositionsMm[i * 2] = x * 1000;
      patternPositionsMm[i * 2 + 1] = y * 1000;
      uvsInDrawOrder[i * 2] = unit((x * 1000 - minX) / (maxX - minX));
      uvsInDrawOrder[i * 2 + 1] = unit((y * 1000 - minY) / (maxY - minY));
      if (cottonWeaveUvInDrawOrder) {
        const [u, v] = net.physicalFlat(vertex);
        cottonWeaveUvInDrawOrder[i * 2] = (u * cosine + v * sine) * cottonRepeatsPerM;
        cottonWeaveUvInDrawOrder[i * 2 + 1] = (-u * sine + v * cosine) * cottonRepeatsPerM;
      }
    }
    return { pieceId, triangleOffset, triangleCount };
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

function pickClothPoint(ray: Ray, positions: Float32Array, corners: Uint32Array) {
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const hit = new Vector3();
  const best = new Vector3();
  let distance = Infinity;
  let triangle = -1;

  for (let i = 0; i < corners.length; i += 3) {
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

const maximumSettleFrames = 96;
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
  settleFrameLimit,
  signal,
  isCurrent,
  getPositions,
  pick,
  onFailure,
}: Readonly<{
  sessionId: string;
  settleFrameLimit: number | undefined;
  signal: AbortSignal;
  isCurrent: () => boolean;
  getPositions: () => Float32Array | undefined;
  pick: (ray: Ray) => (NonNullable<ReturnType<typeof pickClothPoint>> & { sourceTarget?: Point3 }) | null;
  onFailure: (error: Error) => void;
}>) {
  const endpoint = new URL('./fashioncraft/grab', window.location.href);
  let held:
    | {
        plane: Plane;
        vertices: Point3;
        weights: Point3;
        targetOffset?: Vector3;
        target?: Point3;
        followSteps: number;
      }
    | undefined;
  let requestId = 0;
  let nativeGrab = false;
  let pendingEdit: {
    command: FittingEdit;
    apply: () => void;
    resolve: () => void;
    reject: (error: Error) => void;
  } | undefined;
  let inFlight: { command: DragCommand; requestId: number } | undefined;
  let queuedBegin: Extract<DragCommand, { type: 'begin' }> | undefined;
  let moveTarget: Point3 | undefined;
  let releaseRequested = false;
  let settling: { remaining: number | undefined; quiet: number } | undefined;
  let paused = false;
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

    void fetch(endpoint, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, commands: [{ ...command, requestId: pending.requestId }] }),
      signal,
    })
      .then(async (response) => {
        if (response.status !== 204)
          throw await localFailure(
            response,
            `The local fitting runner could not move the cloth (${response.status}).`,
          );
      })
      .catch((reason: unknown) => {
        if (inFlight !== pending || signal.aborted) return;
        onFailure(reason instanceof Error ? reason : new Error(String(reason)));
      });
  }

  function flush() {
    if (inFlight || signal.aborted) return;
    if (queuedBegin) {
      const command = queuedBegin;
      queuedBegin = undefined;
      send(command);
    } else if (pendingEdit && (pendingEdit.command.type === 'zip' || (!held && !releaseRequested))) {
      send(pendingEdit.command);
    } else if (moveTarget) {
      const target = moveTarget;
      moveTarget = undefined;
      send({ type: 'move', target });
    } else if (releaseRequested) {
      releaseRequested = false;
      send({ type: 'end' });
    } else if (held?.target && held.followSteps > 0) {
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
        if (paused || !settling || inFlight || held || document.hidden || !isCurrent() || signal.aborted)
          return;
        if (settling.remaining !== undefined) settling.remaining--;
        send({ type: 'settle' });
      });
    }
  }

  function startSettling() {
    settling = { remaining: settleFrameLimit, quiet: 0 };
    flush();
  }

  const grab: MeasurementSurfaceClothGrabV1 = {
    begin(pointer) {
      if (
        paused ||
        !isCurrent() ||
        signal.aborted ||
        (inFlight && inFlight.command.type !== 'settle') ||
        held ||
        pendingEdit?.command.type === 'freeze' ||
        queuedBegin ||
        releaseRequested
      )
        return false;
      const ray = clothRay(pointer);
      if (!ray) return false;
      const picked = pick(ray);
      if (!picked) return false;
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
      // Capture the triangle visible under the pointer. An already-running settle is allowed
      // to finish, but no further gravity step may overtake this new grab.
      queuedBegin = {
        type: 'begin',
        vertices: picked.vertices,
        weights: picked.weights,
        target: picked.sourceTarget ?? picked.target,
      };
      flush();
      return true;
    },
    move(pointer) {
      if (!held || !isCurrent() || signal.aborted) return;
      const point = clothRay(pointer)?.intersectPlane(held.plane, new Vector3());
      if (!point) return;
      if (held.targetOffset) point.add(held.targetOffset);
      held.target = moveTarget = point.toArray();
      // The collision solver may need multiple accepted steps to approach a held pointer.
      // A blocked contact cannot create an endless sequence of native steps.
      held.followSteps = 10;
      flush();
    },
    end() {
      if (!held) return;
      held = undefined;
      releaseRequested = true;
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
    ) {
      const command = inFlight?.command.type;
      if (
        !inFlight ||
        id !== inFlight.requestId ||
        active !== (command === 'zip' || command === 'freeze' ? nativeGrab : command === 'begin' || command === 'move')
      )
        throw new Error('The local fitting runner returned an unexpected cloth movement.');
      nativeGrab = active;
      let status = active ? 'Dragging cloth' : paused ? 'Cloth paused' : 'Cloth ready';
      if (command === 'zip' || command === 'freeze') {
        if (!pendingEdit) throw new Error('The local fitting runner returned an unexpected fitting change.');
        pendingEdit.apply();
        pendingEdit.resolve();
        pendingEdit = undefined;
      }
      if (command === 'end' || (command === 'zip' && !active) || (command === 'freeze' && !paused))
        startSettling();
      if (settling) {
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
  onPlayback?: (setPaused: (paused: boolean) => Promise<void>) => void;
  onInteractionError?: (message: string) => void;
}>;

export const SHIRT_NATIVE_FITTING_AVAILABLE = false;

export async function playLocalShirtFitting(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  input: ModelDisplayedTriangleBodyOwnedInputV1,
  signal: AbortSignal,
  onFrame: (cloth: ShirtClothFrame, status: string) => void,
  options: RequestOptions,
) {
  if (!SHIRT_NATIVE_FITTING_AVAILABLE) throw new Error('3D unavailable');
  signal.throwIfAborted();
  const engine = SHIRT_FITTING_ENGINES[options.engine];
  const displayedBody = projectCurrentModelDisplayedTriangleBodyInputV1(input);
  if (!displayedBody) throw new Error('The rendered Lekalo mannequin is unavailable.');
  const bodyChanged = new AbortController();
  const bodyChangedError = new Error('The mannequin changed. Run the fitting again.');
  const unbindBody = subscribeModelDisplayedTriangleBodyInputInvalidationV1(input, () =>
    bodyChanged.abort(bodyChangedError),
  );
  const sourceSignal = AbortSignal.any([signal, bodyChanged.signal]);
  const lostInteraction = new AbortController();
  const requestSignal = AbortSignal.any([sourceSignal, lostInteraction.signal]);
  const isCurrent = () => !sourceSignal.aborted && input.isCurrent();
  const geometry = new BufferGeometry();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let live: ReturnType<typeof createClothGrab> | undefined;
  let lastFrame: ShirtClothFrame | undefined;
  let final: { step: number; maximumSeamGapMm: number; elapsedMs: number } | undefined;
  try {
    fixture = unfoldShirtForFitting(fixture);
    const linkedCollar = collarUnitIds.every((id) => fixture.pieces.some(({ pieceId }) => pieceId === id));
    const hasCanonicalShirtStages = (fixture.canonicalShirt || fixture.gradedShirt) && shirtReferenceRoles.every(({ role }) =>
      fixture.pieces.some(({ pieceId }) => pieceId === role) ||
      (linkedCollar && collarSourceIds.some((id) => id === role)));
    const binding = options.reference?.binding;
    const authoredYoke =
      binding && options.engine === 'fashioncraft' && !fixture.canonicalShirt
        ? {
            yoke: binding.find(({ role }) => role === 'BP')!.pieceId,
            facing: binding.find(({ role }) => role === 'BP_2')!.pieceId,
            back: binding.find(({ role }) => role === 'BP_1')!.pieceId,
          }
        : undefined;
    const sample = options.reference?.fixture;
    const samplePlacement = sample ? initialFashionCraftPlacements(sample) : undefined;
    // A user crease needs the original material chart. The specialized back recipe
    // replaces the back and facing triangles. The regular yoke plan keeps their mesh.
    const touchesBackRecipe = (pieceId: string) =>
      pieceId === authoredYoke?.back || pieceId === authoredYoke?.facing;
    const rebuildBack = authoredYoke && !fixture.authoredPatternMarks?.some(
      ({ clothFold, pieceId }) => clothFold && touchesBackRecipe(pieceId),
    ) && !fixture.seams.some((seam) => seam.allowancePress &&
      seamChains(seam).flat().some(({ pieceId }) => touchesBackRecipe(pieceId)));

    const useBackStart =
      fixture.sha256 === draftMWorkspaceSha256 &&
      options.useReferenceMannequin &&
      rebuildBack &&
      samplePlacement &&
      binding?.every(({ role, pieceId }) => {
        // The reference shirt's collar shell has its own neckline clearance.
        if (role === 'CLR_3') return true;
        const placed = placements.find((part) => part.pieceId === pieceId);
        const reference = samplePlacement.find((part) => part.pieceId === role);
        return (
          placed &&
          reference &&
          placed.translationM.every((value, i) => value === reference.translationM[i]) &&
          placed.rotationRowMajor.every((value, i) => value === reference.rotationRowMajor[i])
        );
      });
    const shellId = binding?.find(({ role }) => role === 'CLR_3')?.pieceId;
    const facingId = binding?.find(({ role }) => role === 'CLR_4')?.pieceId;
    const authoredCollar =
      useBackStart &&
      shellId &&
      facingId &&
      usesLayerAssemblyCollarStart(
        placements.find(({ pieceId }) => pieceId === shellId),
        samplePlacement?.find(({ pieceId }) => pieceId === 'CLR_3'),
      )
        ? ([shellId, facingId] as const)
        : undefined;
    const initialRequest = prepareFashionCraftInput(fixture, placements, displayedBody, {
      authoredYoke,
      authoredCollar,
      placementSeams: options.placementSeams,
      gradedSleeveClearanceM: options.gradedSleeveClearanceM,
      fineInteriorPieceId: useBackStart ? authoredYoke?.back : undefined,
      signal: requestSignal,
      useDefaultTorso: options.useDefaultTorso && hasCanonicalShirtStages,
      stageDefaultCollar: options.buttoned !== false,
      simulation: {
        assemblyFrontPanels: options.supportFrontDuringAssembly && hasCanonicalShirtStages
          ? ['FP_R', 'FP_L']
          : undefined,
        sewingFramesPerOperation: 12,
        drapeFrames: 45,
        frameEvery: 1,
        iterations: 8,
        maxSubsteps: 8,
        drapeFabric: options.drapeFabric,
        pressSeams: Object.fromEntries(
          fixture.seams.filter(({ pressFlat, zipper }) => pressFlat && !zipper).map(({ id }) => [id, 6]),
        ),
        interfacingCoverage: Object.fromEntries(
          Array.from(fixture.authoredInterfacings ?? [], ([pieceId, spec]) => [
            pieceId,
            Math.min(1, spec.areaMm2 / areaOf(spec.materialOutline)),
          ]),
        ),

        // The shoulder and yoke joins stabilize the front before the button tacks pull it in.
        closureAfterOperation: hasCanonicalShirtStages ? 80 : fixture.seams.at(-1)?.operationNumber,
        // Keep the prewrapped sleeves around the arms until their Assembly Order
        // operation starts. Unconstrained panels otherwise relax while the torso sews.
        holdPanelsUntilFirstSeam: hasCanonicalShirtStages ? ['SL_R', 'SL_L'] : undefined,
      },
    });
    let request: FashionCraftInput = initialRequest;
    let unfoldedReferencePose: FashionCraftInput | undefined;
    const finishedPattern =
      rebuildBack ? planAuthoredYoke(fixture, authoredYoke)?.finishedPattern : undefined;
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
      if (finishedPattern) {
        const unturned = prepareFashionCraftInput(fixture, placements, displayedBody, {
          placementSeams: options.placementSeams,
          signal: requestSignal,
          useDefaultTorso: options.useDefaultTorso,
          stageDefaultCollar: options.buttoned !== false,
        });
        unfoldedReferencePose = applyShirtReferencePose(
          unturned,
          source,
          options.reference.binding,
          fixture,
          sample,
          placements,
          samplePlacement,
          requestSignal,
        );
      }
    }
    let buttons = prepareFashionCraftButtons(fixture, request);
    const quilt = prepareQuiltRelief(fixture, request);
    if (quilt) request = { ...request, options: { ...request.options, quiltingPaddingMm: quilt.paddingMm } };
    const preparedThread = prepareTopstitches(fixture, request);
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
        try { return [fashionCraftAttachment(request, mark.pieceId, [x / 1000, y / 1000])]; }
        catch { return []; }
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
        return [{
          id: mark.id, name: label.kind, words: label.words, color: label.color, stitch: label.stitch,
          ratio: label.widthMm / label.heightMm,
          widthM: label.widthMm / 1000, heightM: label.heightMm / 1000, turn: label.turn,
          anchors: (label.stitch === 'Thread loop' ? [at] : labelCorners(label, at))
            .map((point) => attachmentAt(mark.pieceId, point)),
        }];
      } catch { return []; }
    });
    const hardware = (fixture.authoredPatternMarks ?? []).flatMap((mark) => {
      if (!mark.hardware) return [];
      const point = markPath(fixture, mark)[0];
      if (!point) return [];
      const anchor = attachmentAt(mark.pieceId, point);
      return [{ id: 'hardware:' + mark.id, anchor,
        radiusM: mark.hardware.sizeMm / 2000, color: Number.parseInt(mark.hardware.color.slice(1), 16),
        style: hardwareIsTape(mark.hardware) || ['Hook and eye', 'Trouser hook', 'Buckle', 'Slider'].includes(mark.hardware.kind)
          ? 'toggle' : 'hardware',
      }];
    });
    const laceAnchors = (fixture.authoredPatternMarks ?? []).flatMap(({ lacing }) => {
      if (!lacing) return [];
      const [a, b] = lacingRoutes(fixture, lacing);
      const aAnchors = a.map((point) => attachmentAt(lacing.a.pieceId, point));
      const bAnchors = b.map((point) => attachmentAt(lacing.b.pieceId, point));
      const color = Number.parseInt(lacing.color.slice(1), 16);
      hardware.push(...[...aAnchors, ...bAnchors].map((anchor, index) => ({
        id: 'eyelet:' + index, anchor, color: 0x777572, radiusM: lacing.diameterMm / 2000, style: 'hardware',
      })));
      return lacingRungs(lacing).map(([i, j]) => ({ a: aAnchors[i]!, b: bAnchors[j]!, color }));
    });
    let markers = hardware.map(({ id, anchor, color, radiusM, style }) => ({
      id, anchor, color, radiusM, style,
    }));
    laceAnchors.push(...reinforcementLines);
    let thread = [...preparedThread.anchors, ...laceAnchors.flatMap(({ a, b }) => [a, b])];
    const threadColors = Uint32Array.from([
      ...preparedThread.colors, ...laceAnchors.flatMap(({ color }) => [color, color]),
    ]);
    const closures =
      options.buttoned === false
        ? []
        : buttons
            .filter((button) => isFastenerClosed(true, options.unfastened, button))
            .map(({ id, a, b }) => ({ id, a, b }));
    const closedButtons = new Set(closures.map(({ id }) => id));
    const [topButton, secondButton] = ['placket-button-1', 'placket-button-2'].map((id) =>
      closures.find((closure) => closure.id === id),
    );
    const stagedCollar = request.options?.stagePanelsUntilFirstSeam?.includes('CLR_3');
    const facingTacks = stagedCollar
      ? [
          ...prepareFashionCraftCollarFacing(fixture, request),
          // The roll stations refer to path IDs on the original M chart.
          ...(fixture.gradedShirt ? [] : prepareFashionCraftCollarRoll(fixture, request)),
        ]
      : [];
    const layerTacks = prepareFashionCraftLayerTacks(fixture, request, 64);
    const { yokeConstruction, ...baseScene } = request;
    const hasFinishedBack = authoredYoke && finishedPattern && unfoldedReferencePose;
    if (
      !hasFinishedBack &&
      yokeConstruction &&
      layerTacks.length + yokeConstruction.stitches.length <= 64
    ) {
      for (const { id, yoke, backing } of yokeConstruction.stitches) {
        layerTacks.push({
          id,
          a: fashionCraftAttachment(request, yokeConstruction.yoke, [
            yoke.x * 0.001,
            yoke.y * 0.001,
          ]),
          b: fashionCraftAttachment(request, yokeConstruction.back, [
            backing.x * 0.001,
            backing.y * 0.001,
          ]),
          afterOperation: yokeConstruction.operation,
        });
      }
    }
    let scene: FashionCraftFinishedScene = { ...baseScene, closures, facingTacks, layerTacks };
    if (hasFinishedBack) {
      const { scene: finished, remapAttachment } = prepareFinishedAuthoredBack(
        scene,
        unfoldedReferencePose!,
        authoredYoke!,
        finishedPattern!,
        draftMLowerHem(fixture, authoredYoke!.back),
      );
      scene = useBackStart
        ? orientShirtBackForSewing(
            finished,
            authoredYoke,
            finishedPattern.joinId,
            finishedPattern.joinBackSide,
          )
        : finished;
      buttons = buttons.map((button) => ({
        ...button,
        a: remapAttachment(button.a),
        b: remapAttachment(button.b),
      }));
      thread = thread.map(remapAttachment);
      labels = labels.map((label) => ({ ...label, anchors: label.anchors.map(remapAttachment) }));
      markers = markers.map((trim) => ({ ...trim, anchor: remapAttachment(trim.anchor) }));
      remapZip(remapAttachment);
    }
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
    if (useBackStart && hasFinishedBack && binding) {
      if (scene.lateCloth) {
        scene = {
          ...scene,
          lateCloth: {
            ...scene.lateCloth,
            seamStiffness: { ...scene.lateCloth.seamStiffness, ...draftMFinishingStiffness },
          },
        };
      }
      scene = stageAuthoredTorso(scene, binding);
      scene = prepareFashionCraftYokeTuck(
        scene,
        authoredYoke!,
        finishedPattern!.joinId,
        finishedPattern!.joinBackSide,
      );
      const yokePresentation = prepareFashionCraftYokePresentation(
        scene,
        unfoldedReferencePose!,
        fixture,
        authoredYoke!,
        finishedPattern!,
      );
      if (yokePresentation) {
        scene = yokePresentation.scene;
        const attach = yokePresentation.remapAttachment;
        buttons = buttons.map((button) => ({
          ...button,
          a: attach(button.a),
          b: attach(button.b),
        }));
        thread = thread.map(attach);
        remapZip(attach);
      }
      const sleeves = binding.flatMap(({ role, pieceId }) =>
        role === 'SL_R' || role === 'SL_L' ? [pieceId] : [],
      );
      scene = prepareFashionCraftSleeveUnderarm(scene, sleeves);
      scene = prepareFashionCraftRearArmholeAllowances(scene, sleeves);
      if (authoredCollar) {
        const collar = prepareFashionCraftAuthoredCollar(scene, fixture, binding);
        const collarPrepared = collar !== scene;
        scene = collar;
        if (collarPrepared && options.formPlacket) {
          const placketForming = prepareFashionCraftPlacketForming(
            scene,
            fixture,
            binding,
            options.stageLastPlacketButton,
          );
          if (placketForming) scene = { ...scene, options: { ...scene.options, placketForming } };
        }
        if (collarPrepared && options.retainPlacketContact) {
          scene = retainFashionCraftPlacketContact(scene, fixture, binding);
        }
      }
    }
    if (useBackStart && hasFinishedBack && authoredYoke) {
      scene = balanceFashionCraftBackStart(scene, authoredYoke.back);
      const capOperations = [100, 110, 120, 140, 150, 160];
      if (capOperations.every((operationNumber) => fixture.seams.some((seam) =>
        seam.operationNumber === operationNumber && seam.notchSections && seam.stitchOn === 'sewing',
      ))) scene = stageFlatAuthoredYoke(scene, authoredYoke, placements);
      const allowanceSeating = finishedPattern &&
        deriveDraftMBackAllowanceSeating(scene, authoredYoke, finishedPattern);
      request = allowanceSeating ? { ...scene, options: { ...scene.options, allowanceSeating } } : scene;
    } else {
      request = scene;
    }
    function bindZipGraphics(sections: ShirtFixture) {
      const markers = prepareFashionCraftZippers(sections, zipMaterialChart);
      const station = (entry: (typeof markers)[number]['at']) => (
        { ...entry, anchor: attachZip(entry.anchor) }
      );
      return {
        hardware: markers.map(({ at, path, ...handle }) => ({
          ...handle, at: station(at), path: path.map(station),
        })),
        surfaces: remapFashionCraftZipSurfaces(
          prepareFashionCraftZipSurfaces(sections, zipMaterialChart), attachZip,
        ),
      };
    }
    const mountedZips = bindZipGraphics(fixture);
    let zippers = mountedZips.hardware;
    let zipSurfaces = mountedZips.surfaces;
    const useCottonWeave = options.drapeFabric === 'cotton' &&
      Object.values(request.options?.panelFabrics ?? {}).every(({ preset }) => preset === 'cotton');
    let activeVertices = request.lateCloth?.baseVertexCount ?? request.vertices.length;
    let preview = preparePreviewChart(fixture, request, activeVertices, useCottonWeave);
    // The clean surface follows the original native cloth, while DXF and 2D
    // retain the cut perimeter, allowances and other manufacturing markings.
    const sewingRings = new Map<string, readonly NetChartPoint[]>();
    const cleanSource = fixture.sha256 === draftMWorkspaceSha256 &&
      !fixture.authoredHems?.size && !fixture.authoredFinishes?.size &&
      (fixture.authoredAllowances?.size ?? 0) === 0;
    if (cleanSource) {
      for (const { pieceId } of fixture.pieces) {
        const contour = shirtStitchingContour(fixture, pieceId);
        if (contour?.length) sewingRings.set(pieceId, contour.map(({ x, y }) => [x * 0.001, y * 0.001]));
      }
    }
    const usesCutConstruction = fixture.seams.some(({ stitchOn, zipper }) => stitchOn === 'cut' || zipper);
    const acceptedSeams = new Map(fixture.seams.map((seam) => [seam.id, seam]));
    const sleeveIds = new Set(binding?.filter(({ role }) => role === 'SL_R' || role === 'SL_L')
      .map(({ pieceId }) => pieceId));
    const assemblySeams = request.seams.flatMap((seam): AssemblySeam[] => {
      const source = acceptedSeams.get(seam.id);
      if (!source || source.zipper || source.stitchOn === 'cut') return [];
      const pieceA = source.sideA.pieceId;
      const pieceB = source.sideB.pieceId;
      if (pieceA === pieceB && !sleeveIds.has(pieceA)) return [];
      // The rails adapter also verifies these same-piece rails have no overlap in 2D.
      return [{ ...seam, kind: pieceA === pieceB ? 'underarm' : 'assembly' }];
    });
    let foldedSource: OriginalFoldSeam | undefined;
    if (finishedPattern && request.artworkFold) {
      const { joinId, joinBackSide, plan } = finishedPattern;
      const sourcePoint = ({ x, y }: { x: number; y: number }): NetChartPoint => [x * 0.001, y * 0.001];
      const { lengthsM, weightsM } = plan.chainMetrics;
      foldedSource = {
        seamId: joinId,
        pairs: plan.stitchPairs.map(({ yoke, back }) => {
          const yokePoint = sourcePoint(yoke.sewing);
          const backPoint = sourcePoint(back.sewing);
          return joinBackSide === 1 ? [yokePoint, backPoint] : [backPoint, yokePoint];
        }),
        chainMetrics: {
          lengthsM: joinBackSide === 1 ? lengthsM : [lengthsM[1], lengthsM[0]],
          weightsM,
        },
      };
    }
    function cleanPreview(count: number) {
      if (sewingRings.size === 0 || sewingRings.size !== fixture.pieces.length || usesCutConstruction) return;
      const mesh = prepareFashionCraftNetPreview(
        request, count, sewingRings, assemblySeams, foldedSource,
      );
      return { mesh, ...prepareNetArtwork(fixture, request, mesh, useCottonWeave) };
    }
    let net = cleanPreview(activeVertices);
    const fitMapSampler = () => prepareShirtFitMap(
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
      preview = preparePreviewChart(fixture, request, count, useCottonWeave);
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
    const registeredRails = engine.wireName === 'fashioncraft-vbd-ogc'
      ? request.zipperRails ?? [] : [];
    const baseVertexCount = request.lateCloth?.baseVertexCount ?? request.vertices.length;
    const alteredGroups = new Set(registeredRails.flatMap((rail) =>
      rail.pairs.some(([a, b]) => a >= baseVertexCount || b >= baseVertexCount) || request.seams.some((seam) =>
      ownsZipperRun(rail.id, seam.id) && !rail.pairs.some((_, from) =>
        from + seam.pairs.length <= rail.pairs.length &&
        seam.pairs.every(([a, b], offset) => {
          const pair = rail.pairs[from + offset]!;
          return pair[0] === a && pair[1] === b;
        }),
      ),
    ) ? [rail.group] : []));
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

    const upperPlacketReturn =
      useBackStart && hasFinishedBack && authoredCollar && options.formPlacket && options.engine !== 'seamstress'
        ? prepareDraftMUpperPlacketReturn(request, [...closedButtons])
        : undefined;
    const fitUrl = new URL('./fashioncraft/fit?interactive=1', window.location.href);
    if (options.engine === 'seamstress') fitUrl.searchParams.set('solver', options.engine);
    const response = await fetch(fitUrl, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...scene,
        zipperRails: nativeRails.map(({ group, id, operation, pairs }) => ({ group, id, operation, pairs })),
        options: {
          ...request.options,
          ...(upperPlacketReturn && { placketUpperReturn: upperPlacketReturn }),
          // Tighten the two loaded fasteners after the collar and fabric have settled.
          closureFinishingStiffnessNPerM: options.reference
            ? Object.fromEntries(
                buttons.flatMap(({ id }, index) =>
                  closedButtons.has(id) ? [[id, index === 0 ? 26000 : 10500]] : [],
                ),
              )
            : {
                ...(topButton && {
                  // The cotton M pleat changes how the neckline loads the top fastener.
                  [topButton.id]:
                    stagedCollar && fixture.backYokePleat && options.drapeFabric === 'cotton'
                      ? 26000
                      : 12000,
                }),
                ...(secondButton && { [secondButton.id]: 2500 }),
              },
        },
        panels: options.materialId
          ? request.panels.map((panel) => ({ ...panel, material: options.materialId }))
          : request.panels,
      }),
      signal: requestSignal,
    });
    if (!response.ok)
      throw await localFailure(
        response,
        `Local ${engine.label} request failed (${response.status}).`,
      );
    if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson'))
      throw new Error(`The local ${engine.label} runner did not return a frame stream.`);

    reader = response.body.getReader();
    const sessionId = response.headers.get('X-Lekalo-Fitting-Session');
    if (!sessionId)
      throw new Error(`The local ${engine.label} runner did not open a drag session.`);
    const vertexCount = request.vertices.length;
    let latestIndexed: Float32Array | undefined;
    let latestDisplay: Float32Array | undefined;
    const interaction = createClothGrab({
      sessionId,
      // This assembled garment can keep settling after its initial fit. Stop only when quiet
      // or when the user aborts or changes the live fitting session.
      settleFrameLimit: request.options?.assemblyFrontPanels ? undefined : maximumSettleFrames,
      signal: requestSignal,
      isCurrent,
      getPositions: () => latestIndexed,
      pick: (ray) => {
        if (net && latestDisplay && latestIndexed) {
          const hit = pickClothPoint(ray, latestDisplay, net.mesh.corners);
          if (!hit) return null;
          const { vertices, weights } = net.mesh.sourceHit(hit.triangleOffset, hit.weights);
          const sourcePosition = latestIndexed;
          const sample = (axis: number) => vertices.reduce(
            (sum, vertex, corner) => sum + sourcePosition[vertex * 3 + axis]! * weights[corner]!,
            0,
          );
          const sourceTarget: Point3 = [sample(0), sample(1), sample(2)];
          return { ...hit, vertices, weights, sourceTarget };
        }
        return latestIndexed ? pickClothPoint(ray, latestIndexed, preview.corners) : null;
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
    const nativePlayback = response.headers.get('X-Lekalo-Fitting-Playback') === '1';
    const playbackUrl = new URL('./fashioncraft/playback', window.location.href);
    const setNativePaused = async (paused: boolean) => {
      const result = await fetch(playbackUrl, {
        method: 'POST', mode: 'same-origin', credentials: 'omit', redirect: 'error',
        signal: requestSignal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, paused }),
      });
      if (result.status !== 204) throw await localFailure(result, 'Fitting playback is unavailable.');
    };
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
      const panels = request.panels.filter((panel) => (panel.sourcePieceId ?? panel.id) === pieceId);
      if (!liveFreeze || !final || !panels.length)
        return Promise.reject(new Error('This piece is unavailable in the live fitting.'));
      return interaction.edit({ type: 'freeze', panels: panels.map(({ id }) => id), frozen }, () => {
        if (frozen) {
          frozenPieces.add(pieceId);
          if (latestDisplay) for (const { id } of panels) frozenDisplay.set(id, latestDisplay);
        } else {
          frozenPieces.delete(pieceId);
          for (const { id } of panels) frozenDisplay.delete(id);
        }
      });
    };

    const updateZipper: NonNullable<ShirtClothFrame['updateZipper']> = (group, values) => {
      if (!liveZips || !final) return;
      const rails = nativeRails.filter((rail) => rail.group === group);
      if (!rails.length || (!liveZipContact && rails.some(({ operation }) => layeredSeamOperations.has(operation)))) return;
      const changed = fixture.seams.flatMap((seam) => seam.zipper?.group === group
        ? [{ ...seam, zipper: { ...seam.zipper, ...values } }] : []);
      const zipById = new Map(changed.map(({ id, zipper }) => [id, zipper]));
      const updates = rails.map((rail) => {
        // Casing joins use the setting on their owning physical seam.
        const id = rail.endpoint === undefined ? rail.id : rail.id.split(':casing:')[0]!;
        const zip = zipById.get(id);
        if (!zip) throw new Error('The fitted zipper path could not be found.');
        const runs = zipperRailRuns(rail, zip).map(({ from, to, metrics }) =>
          ({ from, to, ...(metrics ? { chainMetrics: metrics } : {}) }),
        );
        return { rail, zip, runs };
      });
      const sections = { ...fixture, seams: changed };
      const { hardware: nextHardware, surfaces: nextSurfaces } = bindZipGraphics(sections);
      const removed = (id: string) => rails.some((rail) => ownsZipperRun(rail.id, id));
      const nextSeams = [
        ...visualSeams.filter(({ id }) => !removed(id)),
        ...updates.flatMap(({ rail, zip }) => zipperRailSeams(rail, zip)),
      ];
      return interaction.edit({
        type: 'zip',
        group,
        rails: updates.map(({ rail, runs }) => ({ id: rail.id, runs })),
      }, () => {
        visualSeams = nextSeams;
        pairs = orderedSeamPairs({ ...request, seams: visualSeams });
        zippers = [...zippers.filter(({ id }) => id.split(':')[1] !== group), ...nextHardware];
        zipSurfaces = [...zipSurfaces.filter(({ surface }) => surface.zipperId !== group), ...nextSurfaces];
      });
    };

    const publish = (
      record: StreamRecord,
      step: number,
      status: string,
      indexed = readPositions(record.positions, vertexCount),
    ) => {
      const { corners, ranges, cottonWeaveUvInDrawOrder, patternPositionsMm } = net
        ? { corners: net.mesh.corners, ranges: net.ranges,
            cottonWeaveUvInDrawOrder: net.cottonWeaveUvInDrawOrder, patternPositionsMm: net.patternPositionsMm }
        : preview;
      const maximumSeamGapMm = gapMillimeters(record.maxSeamGapM);
      geometry.setAttribute('position', new BufferAttribute(indexed, 3));
      geometry.computeVertexNormals();
      const indexedNormals = geometry.getAttribute('normal');
      const sample = (vertex: number, axis: number) => indexed[vertex * 3 + axis]! +
        (quilt?.reliefM[vertex] ?? 0) * indexedNormals.getComponent(vertex, axis);
      const surface = net?.mesh.render(sample, weldActivation, frozenDisplay);
      latestDisplay = surface?.positions;
      const positionsM = new Float32Array(corners.length * 3);
      const normals = new Float32Array(positionsM.length);
      for (const [corner, vertex] of corners.entries()) {
        const out = corner * 3;
        const source = vertex * 3;
        for (let k = 0; k < 3; k++) {
          positionsM[out + k] = surface ? surface.positions[source + k]! : sample(vertex, k);
          normals[out + k] = surface ? surface.normals[source + k]! : indexedNormals.getComponent(vertex, k);
        }
      }
      latestIndexed = indexed;
      lastStep = step;
      lastFrame = {
        positionsM,
        normals,
        cottonWeaveUvInDrawOrder,
        patternPositionsMm,
        frameNumber: step,
        fitMapValues: final ? sampleFitMap(indexed, record.contactPressurePa) : undefined,
        ranges,
        isCurrent,
        showBackside: true,
        grab: final ? interaction.grab : undefined,
        freezePiece: final && liveFreeze ? freezePiece : undefined,
        frozenPieces: frozenPieces.size ? new Set(frozenPieces) : undefined,
        updateZipper: final && liveZips ? updateZipper : undefined,
        zippers: projectFashionCraftZipSurfaces(
          zipSurfaces, indexed, (vertex, axis) => indexedNormals.getComponent(vertex, axis),
        ),
        buttons: [
          ...fashionCraftButtonMarkers(buttons, indexed, closedButtons),
          ...projectZipperHandles(zippers, indexed, (vertex, axis) => indexedNormals.getComponent(vertex, axis)),
          ...markers.flatMap(({ anchor: { vertices, weights }, ...trim }) => {
            if (vertices.some((vertex) => vertex * 3 >= indexed.length)) return [];
            const read = (sample: (vertex: number, axis: number) => number) => {
              const at = (axis: number) => vertices.reduce(
                (sum, vertex, corner) => sum + weights[corner]! * sample(vertex, axis), 0);
              return [at(0), at(1), at(2)] as const;
            };
            return [{ ...trim, positionM: read((vertex, axis) => indexed[vertex * 3 + axis]!),
              normal: read((vertex, axis) => indexedNormals.getComponent(vertex, axis)) }];
          }),
        ],
        labels: labels.flatMap<MeasurementSurfaceClothLabelV1>(({ anchors, widthM, heightM, turn, ...label }) => {
          if (anchors.some(({ vertices }) => vertices.some((vertex) => vertex * 3 >= indexed.length))) return [];
          const offset = label.name === 'Woven patch' || label.name === 'Hang tag' || label.name === 'Flag label' ? 0.0012 : -0.0012;
          const project = ({ vertices, weights }: (typeof anchors)[number], axis: number, rise = offset) =>
            vertices.reduce((sum, vertex, corner) =>
              sum + weights[corner]! * (indexed[vertex * 3 + axis]! + rise * indexedNormals.getComponent(vertex, axis)), 0);
          if (label.stitch === 'Thread loop') {
            const attachment = anchors[0]!;
            const anchor = new Vector3(project(attachment, 0), project(attachment, 1), project(attachment, 2));
            const out = new Vector3(...[0, 1, 2].map((axis) =>
              (project(attachment, axis, 0.002) - project(attachment, axis, 0)) / 0.002) as [number, number, number]);
            if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
            out.normalize();
            const axis = new Vector3(0, 1, 0);
            const across = axis.clone().cross(out);
            if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
            across.normalize().applyAxisAngle(axis, turn * Math.PI / 180).multiplyScalar(widthM / 2);
            const top = anchor.clone().addScaledVector(out, 0.006).addScaledVector(axis, -0.013);
            const bottom = top.clone().addScaledVector(axis, -heightM);
            const positionsM = Float32Array.from([
              ...bottom.clone().sub(across).toArray(), ...bottom.clone().add(across).toArray(),
              ...top.clone().add(across).toArray(), ...top.clone().sub(across).toArray(),
            ]);
            const middle = anchor.clone().lerp(top, 0.5).addScaledVector(out, 0.003);
            const loopM = Float32Array.from([...anchor.toArray(), ...middle.toArray(), ...middle.toArray(), ...top.toArray()]);
            return [{ ...label, positionsM, loopM }];
          }
          const positionsM = Float32Array.from(anchors.flatMap((anchor) => [0, 1, 2].map((axis) => project(anchor, axis))));
          return [{ ...label, positionsM }];
        }),
        maximumSeamGapMm,
        stitchVertexCount: preparedThread.anchors.length,
        threadStitches: preparedThread.ranges,
        threadColors: thread.length ? threadColors : undefined,
        threadSegmentsM: thread.length
          ? projectTopstitches(thread, indexed, (vertex, axis) =>
              indexedNormals.getComponent(vertex, axis),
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
        throw new Error(
          typeof record.message === 'string' && record.message.trim()
            ? record.message.trim().slice(0, 420)
            : `The local ${engine.label} fitting stopped.`,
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
        interaction.acknowledge(record.requestId, active, positions, (status) =>
          publish(record, step, status, positions),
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
        const panelFabricCount = Object.keys(request.options?.panelFabrics ?? {}).length;
        const interfacedCount = Object.values(request.options?.interfacingCoverage ?? {}).filter(
          (value) => value > 0,
        ).length;
        const chainCount = request.seams.filter(({ chainMetrics }) => chainMetrics).length;
        const hemCount = request.options?.hemCreases?.length ?? 0;
        const elasticSegments = request.elasticLines?.reduce((sum, line) => sum + line.vertices.length - 1, 0) ?? 0;

        const pressedAllowanceCount = request.options?.pressedAllowanceCreases?.length ?? 0;
        const allowanceSeatingStations = request.options?.allowanceSeating?.stations.length ?? 0;
        const collarNeedleOperations = request.options?.collarNeedleFollow?.operations ?? [];
        const collarNeedleStations = request.seams.reduce(
          (count, seam) => count + (collarNeedleOperations.includes(seam.operation) ? seam.pairs.length : 0),
          0,
        );
        if (
          (request.lateCloth && record.lateConstruction !== true) ||
          (hemCount && record.hemCreases !== hemCount) ||
          (elasticSegments && record.elasticSegments !== elasticSegments) ||
          (pressedAllowanceCount && record.pressedAllowanceCreases !== pressedAllowanceCount) ||
          (allowanceSeatingStations && record.allowanceSeatingStations !== allowanceSeatingStations) ||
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
          (engine.wireName === 'fashioncraft-vbd-ogc' && quiltedCount > 0 && record.quiltedPanels !== quiltedCount)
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
        // Once the initial fit ends, pause only the interactive settling loop.
        // Release the native process after any pending pause command has finished.
        if (requestedPause) interaction.setPaused(true);
        if (nativePlayback) await queueNativePause(false);
        weldActivation = { phase: 'done' };
        lastFrame = {
          ...lastFrame,
          fitMapValues: latestIndexed ? sampleFitMap(latestIndexed, record.contactPressurePa) : undefined,
          grab: interaction.grab,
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
      publish(record, step, status);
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
      onFrame({ ...lastFrame, grab: undefined, updateZipper: undefined, freezePiece: undefined, frozenPieces: undefined }, message);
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
