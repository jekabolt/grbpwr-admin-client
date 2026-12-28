// The GPU step (wt/cloth-gpu, as the picture lane runs it) as a local fitting runner inside the page.
// It answers the same fit / grab / playback requests as the other runners and writes the same
// records (start, frame, done, dragFrame), so the screen draws it with its own code:
// - the module (in a worker) checks the scene and writes its `start` record, then packs the scene;
// - the package goes through prepareShirt (the picture lane's preparation), the body is the baked
//   distance field of the scene's own mannequin, baked on the GPU for every fit (any measurements);
// - the step runs on the GPU until the cloth rests; positions are read back for every frame sent.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { v4 as uuidv4 } from 'uuid';
import {
  carryFitPositions,
  fitPackageMeshCheck,
} from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/fit-package';
import type { SolverScene } from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/library-input';
import { openSeams } from './open-seams';
import { subdivisionPose } from './subdivision-pose';
import {
  coveredCaps,
  openedHeads,
  capSupportShader,
  type ButtonHead,
  type SewingLayer,
} from './covered-caps';
import { piercedChords } from './pierced-chords';
import { matchesAssembly, shoulderStart, collarRim } from './shoulder-assembly';
import { foldStart, openedFastening, type FoldHistory, type FoldResume } from './fold-resume';
import { temporaryPlacement, type PieceHold } from '../piece-hold';
import type { LayerPress } from '../iron';
import { panelThicknessMm } from '../cloth-cards';
import { ironContacts, ironClearance, syncPressGaps } from './iron-contacts';
import { solverModuleOf } from './solver-module';
import { bakeBodyField, type BodyField } from './body-field';
import { applyFoldLines, foldRise, uncapFoldHinges, type SceneFoldLine } from './fold-terms';
import { SELF_GAP, type SceneFabric } from './gpu-fit-shared';
import type { GpuPrepReply, GpuPrepRequest } from './gpu-fit-shared';
import {
  seamSupports,
  supportOverSeams,
  travelOverSeams,
  travelingContactShader,
} from './pre-fold-support';
import {
  compressionResistance,
  gripSweep,
  restSweep,
  settledContacts,
  crossingSides,
  sewingContacts,
  contactOrder,
  contactPositions,
  orderedContacts,
  snapshotRange,
} from './pre-fold-contacts';
import { closureClearance, sewingPath, stagedStitches, type SewingTack } from './pre-fold-sewing';
import { returnSpans, preFoldGrips, holdPreFolds, releasePreFolds } from './pre-fold-hold';
import {
  crossedEdges,
  crossedMargins,
  crossedPlies,
  hingeSupports,
  supportCrossings,
  prepareShirt,
  contactPressure,
  closurePanels,
} from './prepare-shirt';
import { foldPathForPanel } from './fold-terms';
import { laySewnPair } from './pre-fold-pair';
import { layPreFold } from './pre-fold-start';
import { pleatMeasure, pleatStart, scenePleats } from './pleat-start';
import { lapFronts } from './lap-fronts';
import { clothFormShapeProblem, type SavedClothForm } from '../form-shape';
import { layerInputFromScene, layerOrder, type LayerScene } from '../layer-order';
import { loadPackage } from './vendor/cloth-gpu/src/package.js';
import { gripSurface } from './grip-surface';
import {
  fittingOptions,
  fittingSearch,
  guardedFittingGrid,
  parallelFittingGrid,
} from './fitting-search';
import { denseFittingMesh } from '../fitting-mesh';
import {
  acceptsStitches,
  captureStitches,
  restoreStitches,
  stitchKey,
  type StitchState,
} from './layer-checkpoint';
import { fastSettling, freeFoldTips } from './fast-settling';
import { AFTER_RELEASE, DEFAULT_SETTINGS, ClothSolver } from './vendor/cloth-gpu/src/solver.js';
import probeSystem from './vendor/cloth-gpu/shaders/probe_system.wgsl?raw';
import reducePortable from './vendor/cloth-gpu/shaders/reduce_portable.wgsl?raw';
import reduceSubgroup from './vendor/cloth-gpu/shaders/reduce_subgroup.wgsl?raw';
import selfcontact from './vendor/cloth-gpu/shaders/selfcontact.wgsl?raw';
import step from './vendor/cloth-gpu/shaders/step.wgsl?raw';
import vbd from './vendor/cloth-gpu/shaders/vbd.wgsl?raw';

/** The engine key of this runner in SHIRT_FITTING_ENGINES and the `solver` URL value. */
export const GPU_FIT_SOLVER = 'gpu';

const SHADERS = {
  vbd,
  reduce_portable: reducePortable,
  reduce_subgroup: reduceSubgroup,
  selfcontact,
  probe_system: probeSystem,
  step,
};
/** Sweeps per step and steps per drawn frame, as the picture lane's shirt runs. */
const ITERATIONS = 8;
/** Edges past 110 % of their pattern length get the core's stiff extra energy (on once sewn). */
const STRAIN_LIMIT = 1.1;
const CONTACT = 0.003;
const STEPS_PER_FRAME = 3;
/** The core's defaults for a dense shirt (3 000 vertices and up): 16 sweeps, 2 steps of 1/120 s a frame. */
const DENSE_VERTICES = 3000;
const DENSE_ITERATIONS = 16;
const DENSE_STEPS_PER_FRAME = 2;
/** Frames between two frames sent to the screen (each one reads the positions back). */
const SEND_EVERY = 4;
/** The fit ends at rest, or after this many frames (60 s of cloth time). */
const FRAME_LIMIT = 3600;

type Command = {
  requestId?: unknown;
  type?: unknown;
  vertices?: unknown;
  weights?: unknown;
  target?: unknown;
};

type Session = {
  ended: boolean;
  paused: boolean;
  resume?: () => void;
  commands: Command[];
  wakeCommands?: () => void;
  device?: GPUDevice;
};

const sessions = new Map<string, Session>();
const encoder = new TextEncoder();

const failure = (status: number, message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function end(id: string) {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  session.ended = true;
  session.resume?.();
  session.wakeCommands?.();
  session.device?.destroy();
}

async function prepare(
  scene: string,
  shared: boolean,
): Promise<{ start: string; files: Record<string, ArrayBuffer> }> {
  const module = await solverModuleOf();
  const worker = new Worker(new URL('./gpu-prep.worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<GpuPrepReply>) => {
      worker.terminate();
      if (data.ok) {
        if (data.shared) console.info('[gpufit] single pack with verified assembly masses');
        resolve(data);
      } else reject(new Error(data.message));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'The GPU fitting preparation stopped.'));
    };
    const request: GpuPrepRequest = { module, scene, shared };
    worker.postMessage(request);
  });
}

type Prepared = { start: string; files: Record<string, ArrayBuffer> };

/**
 * The packs of the last Plays in this page, by the SHA-256 of their scene: Play on an unchanged
 * pattern skips the module's check and pack (the page's counterpart of the engine's prep-cache).
 */
const PACKS_KEPT = 2;
let lastStitches: StitchState | undefined;
const packed = new Map<string, Promise<Prepared>>();

async function preparedOf(scene: string): Promise<Prepared> {
  const query = new URLSearchParams(window.location.search);
  const { shared } = fittingOptions(query);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scene));
  const key =
    (shared ? 'shared-' : '') +
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  let result = packed.get(key);
  if (result) console.info('[gpufit] same scene as a recent Play, its pack reused');
  else {
    result = prepare(scene, shared);
    packed.set(key, result);
    result.catch(() => packed.delete(key));
    while (packed.size > PACKS_KEPT) packed.delete(packed.keys().next().value!);
  }
  const { start, files } = await result;
  // copies: the fitting writes into the arrays it loads from these
  return {
    start,
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, bytes.slice(0)])),
  };
}

const point3 = (value: unknown): number[] | undefined =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((x) => typeof x === 'number' && Number.isFinite(x))
    ? (value as number[])
    : undefined;

/**
 * The last GPU fit in this page (Н8): its scene, the cloth's world xyz and the mannequin it sits on.
 * The next `Play` on the same mannequin starts from this cloth, carried onto the new pattern's mesh,
 * instead of the flat layout.
 */
let lastFit: { scene: SolverScene; world: Float32Array; body: string } | undefined;
type FoldCrossing = ReturnType<typeof crossedEdges>[number];
let foldHistory: FoldHistory<FoldCrossing> | undefined;
type ButtonRest = FoldResume<FoldCrossing> & { assemblyGroups: number; world: Float64Array };
let buttonRest: ButtonRest | undefined;
/** The last fit's rest as a cloth form (by quiet or by the frame limit), for the page to keep with its fitting. */
let restForm: SavedClothForm | undefined;
/** A form kept by an earlier page: the next Play with no fit in this page starts from it, once. */
let savedSeed: SavedClothForm | undefined;
export const lastClothForm = () => restForm;
export function seedSavedFit(form: SavedClothForm | undefined) {
  savedSeed = form;
}

/** The fit a kept form stands for on this scene, or why it does not. */
function savedFit(form: SavedClothForm, scene: SolverScene, body: string) {
  const { shape } = form;
  const problem = clothFormShapeProblem(shape);
  if (problem) return problem;
  if (form.build.body !== body) return 'another mannequin';
  const count = shape.positions.length / 3;
  const triangles = (scene as unknown as { triangles?: number[][] }).triangles ?? [];
  const same =
    count === scene.vertices.length &&
    shape.panels.length === scene.panels.length &&
    shape.panels.every(
      (panel, index) =>
        panel.id === scene.panels[index]!.id &&
        panel.vertexStart === scene.panels[index]!.vertexStart &&
        panel.vertexCount === scene.panels[index]!.vertexCount,
    ) &&
    shape.triangles.length === 3 * triangles.length &&
    triangles.every((corners, index) =>
      corners.every((corner, k) => shape.triangles[3 * index + k] === corner),
    );
  // a mesh of its own (another density or cut) is carried by its pattern points, as an edit is
  const kept: SolverScene = same
    ? scene
    : ({
        vertices: Array.from({ length: count }, (_, i) => ({
          flat: [shape.flat[2 * i]!, shape.flat[2 * i + 1]!],
          world: [
            shape.positions[3 * i]!,
            shape.positions[3 * i + 1]!,
            shape.positions[3 * i + 2]!,
          ],
        })),
        panels: shape.panels,
        triangles: Array.from({ length: shape.triangles.length / 3 }, (_, i) => [
          ...shape.triangles.subarray(3 * i, 3 * i + 3),
        ]),
        seams: [],
      } as unknown as SolverScene);
  return { scene: kept, world: shape.positions, body };
}

/** `source` (xyz) moved and turned as a whole to lie closest to `target` (Horn's quaternion fit). */
function rigidFit(source: Float64Array, target: Float64Array) {
  const n = source.length / 3;
  const cs = [0, 0, 0],
    ct = [0, 0, 0];
  for (let i = 0; i < n; i++)
    for (let a = 0; a < 3; a++) {
      cs[a]! += source[3 * i + a]! / n;
      ct[a]! += target[3 * i + a]! / n;
    }
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++)
        S[3 * a + b]! += (source[3 * i + a]! - cs[a]!) * (target[3 * i + b]! - ct[b]!);
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // the largest eigenvector by power iteration on N shifted to be positive
  const shift =
    Math.abs(xx) +
    Math.abs(yy) +
    Math.abs(zz) +
    Math.abs(xy) +
    Math.abs(xz) +
    Math.abs(yx) +
    Math.abs(yz) +
    Math.abs(zx) +
    Math.abs(zy);
  let q = [1, 0, 0, 0];
  for (let k = 0; k < 200; k++) {
    const r = N.map((row, i) => row.reduce((sum, v, j) => sum + v * q[j]!, 0) + shift * q[i]!);
    const len = Math.hypot(...r) || 1;
    q = r.map((v) => v / len);
  }
  const [w, x, y, z] = q as [number, number, number, number];
  const R = [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];
  const out = new Float64Array(source.length);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((a) => source[3 * i + a]! - cs[a]!);
    for (let a = 0; a < 3; a++)
      out[3 * i + a] = ct[a]! + R[a]![0]! * p[0]! + R[a]![1]! * p[1]! + R[a]![2]! * p[2]!;
  }
  return out;
}

/** Panels of `after` whose cut is not the same as in `before` (or that are new). */
function changedPanels(before: SolverScene, after: SolverScene) {
  const old = new Map(before.panels.map((panel) => [panel.id, panel]));
  const changed = new Set<string>();
  for (const panel of after.panels) {
    const was = old.get(panel.id);
    if (!was || was.vertexCount !== panel.vertexCount) {
      changed.add(panel.id);
      continue;
    }
    for (let k = 0; k < panel.vertexCount; k++) {
      const a = before.vertices[was.vertexStart + k]!.flat;
      const b = after.vertices[panel.vertexStart + k]!.flat;
      if (Math.abs(a[0]! - b[0]!) > 1e-6 || Math.abs(a[1]! - b[1]!) > 1e-6) {
        changed.add(panel.id);
        break;
      }
    }
  }
  return changed;
}

/**
 * The baked distance fields of the last mannequins in this page, by the SHA-256 of the body mesh
 * (the mannequin, its size and pose are all in it). The solver only reads the field.
 */
const FIELDS_KEPT = 2;
const fields = new Map<string, BodyField>();

async function bodyFieldKey(vertices: number[][], triangles: number[][]) {
  const xyz = Float64Array.from(vertices.flat());
  const corners = Uint32Array.from(triangles.flat());
  const bytes = new Uint8Array(xyz.byteLength + corners.byteLength);
  bytes.set(new Uint8Array(xyz.buffer));
  bytes.set(new Uint8Array(corners.buffer), xyz.byteLength);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function bodyKey(body: { vertices: number[][]; triangles: number[][] }) {
  let sum = 0;
  for (let i = 0; i < body.vertices.length; i += 97)
    sum += body.vertices[i]!.reduce((a, b) => a + b, 0);
  return `${body.vertices.length}/${body.triangles.length}/${sum.toFixed(6)}`;
}

async function run(
  id: string,
  session: Session,
  scene: string,
  emit: (record: object | string) => void,
  parentPass?: (step: number, world: Float64Array, gap: number) => void,
  beforeOpening = false,
): Promise<
  { world: Float64Array; edgeContact: boolean; rest?: ButtonRest; frames?: number } | undefined
> {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const {
    originalGripAreaM2,
    originalGripPeak: _legacyPeak,
    subdivisionParent,
    priorClosures,
    ...parsed
  } = JSON.parse(scene) as {
    originalGripAreaM2?: readonly number[];
    originalGripPeak?: readonly number[];
    subdivisionParent?: Parameters<typeof subdivisionPose>[0];
    vertices: unknown[];
    body?: { vertices?: number[][]; triangles?: number[][] };
    seams?: { operation?: number; pairs: [number, number][] }[];
    panels: { id: string; sourcePieceId?: string; vertexStart: number; vertexCount: number }[];
    options?: { panelFabrics?: Record<string, { preset?: string }> };
    layerLevels?: Record<string, number>;
    closures?: readonly (SewingTack & { id?: string })[];
    facingTacks?: readonly SewingTack[];
    layerTacks?: readonly SewingTack[];
    priorClosures?: readonly (SewingTack & { id: string })[];
    buttonHeads?: readonly ButtonHead[];
    sewingLayers?: readonly SewingLayer[];
    ironPresses?: LayerPress[];
    pieceHolds?: Record<string, PieceHold>;
    foldLines?: SceneFoldLine[];
    fabric?: SceneFabric;
  };
  const body = parsed.body;
  if (!body?.vertices?.length || !body.triangles?.length)
    throw new Error('The fitting has no mannequin.');
  // A shirt rubs on the body once sewn (without it a hem yanked up hangs): the fabric's own friction.
  const bodyFriction = parsed.fabric?.bodyFriction;
  if (!(typeof bodyFriction === 'number' && bodyFriction >= 0))
    throw new Error(
      "The fitting has no fabric friction on the body (the scene's fabric.bodyFriction).",
    );
  // fold lines set before sewing are this screen's, not the package's: they go onto the bend terms below
  const foldLines = parsed.foldLines ?? [];
  // a fold's band is the arc of the fabric bent onto itself: no thickness, no band
  const thicknessMm = parsed.fabric?.thicknessMm;
  if (foldLines.length && !(typeof thicknessMm === 'number' && thicknessMm > 0))
    throw new Error(
      "The fitting has fold lines but no fabric thickness (the scene's fabric.thicknessMm).",
    );
  const preparedAt = performance.now();
  const query = new URLSearchParams(window.location.search);
  const speed = fittingOptions(query);
  // Calibration belongs to the local comparison fixture. Regular Play
  // and production builds do not load a mannequin-specific profile.
  const profile =
    import.meta.env.DEV &&
    query.get('fitSpeed') === 'staged' &&
    denseFittingMesh() &&
    !query.has('gpuframes')
      ? (await import('../solver-comparison/shirt-m-detailed.json')).default
      : undefined;
  const reference = profile && (await matchesAssembly(scene, parsed.vertices.length, profile));
  if (session.ended) return;
  const { vertices: bodyVertices, triangles: bodyTriangles } = body;
  const prepareField = async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (session.ended) return;
    if (!adapter) throw new Error('No WebGPU adapter.');
    const device = await adapter.requestDevice({
      requiredFeatures: [...adapter.features] as GPUFeatureName[],
      requiredLimits: {
        maxStorageBuffersPerShaderStage: Math.min(
          10,
          adapter.limits.maxStorageBuffersPerShaderStage,
        ),
      },
    });
    session.device = device;
    device.addEventListener('uncapturederror', (event) =>
      console.error(`[gpufit] ${(event as GPUUncapturedErrorEvent).error.message}`),
    );
    if (session.ended) return device.destroy();
    // The body is the current mannequin's distance field, baked here on the solver's own device.
    const fieldKey = await bodyFieldKey(bodyVertices, bodyTriangles);
    if (session.ended) return;
    let field = fields.get(fieldKey);
    if (field) console.info('[gpufit] same mannequin as a recent Play, its body field reused');
    else {
      field = await bakeBodyField(device, bodyVertices.flat(), bodyTriangles.flat());
      if (session.ended) return;
      fields.set(fieldKey, field);
      while (fields.size > FIELDS_KEPT) fields.delete(fields.keys().next().value!);
      console.info(`[gpufit] body field baked in ${field.timing.totalMs.toFixed(0)} ms`);
    }
    return { device, field };
  };
  const prepareCloth = async () => {
    const filesAndStart = await preparedOf(
      subdivisionParent ||
        foldLines.length ||
        parsed.fabric ||
        parsed.layerLevels ||
        parsed.ironPresses ||
        parsed.pieceHolds ||
        parsed.buttonHeads ||
        parsed.sewingLayers
        ? JSON.stringify({
            ...parsed,
            foldLines: undefined,
            fabric: undefined,
            layerLevels: undefined,
            ironPresses: undefined,
            pieceHolds: undefined,
            buttonHeads: undefined,
            sewingLayers: undefined,
          })
        : scene,
    );
    if (session.ended) return;
    console.info(
      `[gpufit] scene checked and packed in ${(performance.now() - preparedAt).toFixed(0)} ms`,
    );
    return filesAndStart;
  };
  // Only bake in parallel on a known input. An invalid scene normally
  // fails the worker's checks before we ask for a device.
  const parallel = reference;
  const [cloth, earlyField] = await Promise.all([
    prepareCloth(),
    parallel ? prepareField() : undefined,
  ]);
  if (session.ended || !cloth) return;
  if (parallel) console.info('[gpufit] parallel preparation joined');
  const { start, files } = cloth;
  const sceneNow = parsed as unknown as SolverScene;
  let previousSteps = 0;
  let subdivision: { world: Float32Array; edgeContact: boolean } | undefined;
  if (subdivisionParent && !parentPass) {
    if (!files['drape-masses.bin']) throw Error('Missing drape masses for mesh refinement.');
    // Sew on the original mesh. Stream its interpolated positions to
    // the final topology so playback never switches vertex indices.
    const project = subdivisionPose(subdivisionParent, sceneNow);
    emit(start);
    const parent = await run(
      id,
      session,
      JSON.stringify({ ...subdivisionParent, body }),
      () => undefined,
      (step, world, maxSeamGapM) => {
        previousSteps = step;
        const pos = project(world);
        const positions = Array.from({ length: pos.length / 3 }, (_, i) => [
          pos[3 * i],
          pos[3 * i + 1],
          pos[3 * i + 2],
        ]);
        emit({ type: 'frame', step, phase: 'drape', positions, maxSeamGapM });
      },
    );
    if (session.ended) return;
    if (!parent) throw Error('Cloth still moving before mesh refinement. Check open seams.');
    subdivision = {
      world: Float32Array.from(project(parent.world)),
      edgeContact: parent.edgeContact,
    };
  }
  // The package's own loader, with its size checks, reads the files the module wrote.
  const base = 'https://package.invalid/';
  let pack = await loadPackage(base, async (url) => {
    const bytes = files[url.href.slice(base.length)];
    if (!bytes) throw new Error(`The packed cloth has no ${url.href.slice(base.length)}.`);
    return bytes;
  });
  if (pack.n !== parsed.vertices.length)
    throw new Error('The packed cloth does not match the scene.');
  const dense = pack.n >= DENSE_VERTICES;
  const stepsPerFrame = dense ? DENSE_STEPS_PER_FRAME : STEPS_PER_FRAME;
  const layers = layerInputFromScene({ ...parsed, foldLines } as unknown as LayerScene);
  const order = layerOrder(layers, new Map(Object.entries(parsed.layerLevels ?? {})), 'simulation');
  for (const r of order.refusals)
    console.warn(
      `[gpufit] no layer order for ${r.pieces.join(' + ')} (${r.by}): ${r.why}; set its layer`,
    );
  for (const r of order.relations)
    if (r.uncertain)
      console.warn(
        `[gpufit] layer order ${r.over} over ${r.under} is uncertain: sewn along ${(100 * r.uncertain.share).toFixed(0)} %`,
      );
  for (const d of order.doubtful)
    console.warn(
      `[gpufit] ${d.pieces.join(' + ')} not taken as layers: sewn along ${(100 * d.share).toFixed(0)} %`,
    );
  const sewnLayers = order.relations.filter((r) => r.by === 'sewn-layers');
  const outerOf = (r: (typeof sewnLayers)[number]) => r.turned ?? r;
  const fastenings = closurePanels(layers.closures ?? [], order.relations);
  const layerPressure = contactPressure(pack.masses, parsed.fabric);
  pack = prepareShirt(pack, {
    layerReferenceMassKg: layerPressure.massRef,
    fastenings,
    twoLayers: sewnLayers.map((r) => {
      const joint = foldLines.find(
        (line) =>
          line.preFold &&
          line.angle &&
          line.panels.includes(r.over) &&
          line.panels.includes(r.under),
      );
      if (joint)
        return {
          outer: joint.panels[0]!,
          lower: joint.panels[1]!,
          seams: parsed.seams ?? [],
          side: joint.toward === 'outside' ? (1 as const) : (-1 as const),
        };
      return { outer: outerOf(r).over, lower: outerOf(r).under, seams: parsed.seams ?? [] };
    }),
  });
  const folds = foldLines.length
    ? applyFoldLines(pack, parsed.panels, foldLines, {
        thicknessM: thicknessMm! / 1000,
        gapM: SELF_GAP,
      })
    : undefined;
  const uncap = folds?.uncap ?? [];
  if (folds)
    console.info(
      `[gpufit] fold lines: ${folds.lines.map((l) => `${l.id} on ${l.panels.join('+') || 'none'}, ${l.hinges} hinges, band ${l.widthMm.toFixed(1)} mm`).join('; ')}`,
    );
  // Н8: on the mannequin of the last fit, start from that cloth carried onto this mesh.
  const onBody = bodyKey(body as { vertices: number[][]; triangles: number[][] });
  let warm: string | undefined;
  // the page's first Play after a reload starts from the rest kept with the fitting
  let restored = false;
  if (savedSeed && !parentPass) {
    const seed = savedSeed;
    savedSeed = undefined;
    const fit = lastFit ? 'a fit in this page' : savedFit(seed, sceneNow, onBody);
    if (typeof fit === 'string') console.info(`[gpufit] the kept rest is not used: ${fit}`);
    else {
      lastFit = fit;
      restored = true;
    }
  }
  const check =
    lastFit && lastFit.body === onBody ? fitPackageMeshCheck(lastFit.scene, sceneNow) : undefined;
  // the same pattern again (e.g. after Initial layout) is a cold start: the drape is asked for anew;
  // a kept rest of this very pattern is not: it is the drape asked for
  if (
    !parentPass &&
    !subdivisionParent &&
    !parsed.pieceHolds &&
    !parsed.ironPresses?.length &&
    !foldLines.some((line) => line.preFold) &&
    lastFit &&
    check &&
    (restored || !(check.sameMesh && check.changedVertices.length === 0))
  ) {
    const carried = check.sameMesh
      ? lastFit.world
      : carryFitPositions(lastFit.scene, lastFit.world, sceneNow);
    const origin = pack.origin as number[];
    const local = pack.positions as Float32Array;
    // A panel whose cut changed starts from its own place in the layout, as in a cold start: carried
    // onto the old drape, an edge that grew cannot slide along its partner and stays open.
    const cut = changedPanels(lastFit.scene, sceneNow);
    for (const panel of sceneNow.panels) {
      const from = panel.vertexStart,
        to = panel.vertexStart + panel.vertexCount;
      if (cut.has(panel.id)) {
        // its own unstrained start shape, moved and turned as a whole onto where the old drape had it
        const start = new Float64Array(3 * (to - from)),
          goal = new Float64Array(3 * (to - from));
        for (let i = from; i < to; i++)
          for (let a = 0; a < 3; a++) {
            start[3 * (i - from) + a] = local[4 * i + a]! + origin[a]!;
            goal[3 * (i - from) + a] = carried[3 * i + a]!;
          }
        const placed = rigidFit(start, goal);
        for (let i = from; i < to; i++)
          for (let a = 0; a < 3; a++) local[4 * i + a] = placed[3 * (i - from) + a]! - origin[a]!;
        continue;
      }
      for (let i = from; i < to; i++)
        for (let a = 0; a < 3; a++) local[4 * i + a] = carried[3 * i + a]! - origin[a]!;
    }
    warm = `${check.sameMesh ? 'same mesh' : `new mesh (${check.problem})`}, cut anew: ${[...cut].join(', ') || 'none'}`;
    if (restored) warm += ', from the kept rest';
  }
  if (!warm) {
    for (const { top, hole, button } of fastenings) {
      const lap = lapFronts(
        pack.positions,
        pack.origin,
        parsed as unknown as Parameters<typeof lapFronts>[2],
        { top, other: top === hole ? button : hole },
      );
      if (lap.lifted)
        console.info(
          `[gpufit] ${top} overlaps the other panel: ${lap.lifted} vertices lifted, ${lap.wereUnder} were under`,
        );
    }
    const pleats = scenePleats(foldLines);
    if (pleats.length) {
      const bv = body.vertices;
      const centre = [0, 1, 2].map((k) => bv.reduce((t, v) => t + v[k]!, 0) / bv.length) as [
        number,
        number,
        number,
      ];
      for (const pleat of pleats) {
        const laid = pleatStart(pack, parsed.panels, pleat, centre, SELF_GAP);
        console.info(
          `[gpufit] pleat on ${pleat.panel} laid made up: ${laid.moved} vertices laid, ${laid.under} turned under, worst edge x${laid.before.toFixed(2)} -> x${laid.worst.toFixed(2)} at ${laid.worstAtMm.join(',')} mm`,
        );
      }
    }
    if (folds) {
      const paired = new Set<SceneFoldLine>();
      for (const line of foldLines) {
        if (!line.preFold || !line.angle || line.panels.length !== 2) continue;
        if (
          laySewnPair(pack, parsed.panels, parsed.seams ?? [], line, SELF_GAP + thicknessMm! / 1000)
        ) {
          paired.add(line);
          (pack.velocities as Float32Array | undefined)?.fill(0);
          console.info('[gpufit] pre-fold: two plies around a shared bend');
        }
      }
      for (const panel of parsed.panels) {
        const turns = foldLines.flatMap((line, i) =>
          !paired.has(line) && line.preFold && line.panels.includes(panel.id) && line.angle
            ? [
                {
                  ...line,
                  path: foldPathForPanel(line, panel, parsed.panels, pack.uv),
                  widthM: folds.lines[i]!.widthMm / 1000,
                },
              ]
            : [],
        );
        if (!turns.length) continue;
        const moved = layPreFold(pack, panel, turns);
        console.info(`[gpufit] pre-fold: ${turns.length} turns, ${moved} vertices laid`);
        (pack.velocities as Float32Array | undefined)?.fill(0);
      }
    }
  }
  // A folded fastening is carried by the turned ply, which only
  // exists once all the authored turns have been laid out.
  const beforeCaps = pack.termCount;
  const spans =
    import.meta.env.DEV &&
    !warm &&
    parsed.sewingLayers?.length &&
    thicknessMm &&
    query.get('fitFoldContact') === 'spans'
      ? returnSpans(pack, parsed.panels, foldLines, SELF_GAP + thicknessMm / 1000)
      : [];
  if (spans.length) console.info('[gpufit] return edge pairs: ' + spans.length);
  if (
    parsed.sewingLayers &&
    (spans.length || parsed.sewingLayers.some((layer) => layer.caps?.length))
  ) {
    pack = coveredCaps(
      pack,
      parsed.panels,
      parsed.sewingLayers,
      parsed.closures ?? [],
      (panel) => panelThicknessMm(panel, parsed.options, thicknessMm),
      layerPressure,
      SELF_GAP,
      SELF_GAP,
      undefined,
      spans,
    );
  }
  let capCount = pack.termCount - beforeCaps;
  if (capCount) console.info(`[gpufit] covered fastening contacts: ${capCount}`);
  const measured = files['drape-masses.bin'];
  const eligible =
    !subdivisionParent &&
    !parentPass &&
    speed.enabled &&
    !!measured &&
    dense &&
    !warm &&
    !restored &&
    !parsed.pieceHolds &&
    !parsed.ironPresses?.length;
  const candidate =
    eligible && foldLines.some((f) => f.preFold)
      ? foldStart(foldHistory, lastFit, sceneNow, check)
      : undefined;
  const timing = profile?.trajectory;
  const shoulder =
    profile &&
    reference &&
    eligible &&
    !candidate &&
    folds &&
    timing &&
    stepsPerFrame === timing.stepsPerFrame &&
    DENSE_ITERATIONS === timing.fullIterations &&
    SEND_EVERY === timing.sendEvery &&
    !parsed.layerTacks?.some((t) => t.afterOperation !== undefined)
      ? await shoulderStart(pack, parsed, profile)
      : undefined;
  if (session.ended) return;
  if (shoulder) console.info('[gpufit] shoulder assembly with local armhole sweeps');
  const allPresses = parsed.ironPresses ?? [];
  const bindPresses = (presses: readonly LayerPress[], local: Float32Array) =>
    presses.flatMap((press) => {
      const index = allPresses.indexOf(press);
      try {
        const pairs = ironContacts(
          { ...pack, positions: local },
          parsed.panels,
          press,
          (panel) => panelThicknessMm(panel, parsed.options, thicknessMm),
          Number(pack.settings?.selfQuery ?? DEFAULT_SETTINGS.selfQuery),
        );
        console.info(
          `[gpufit] iron ${index + 1}: ${pairs.length} contacts, ${pairs[0]!.height * 1000} mm`,
        );
        return pairs;
      } catch (reason) {
        const detail = reason instanceof Error ? reason.message : 'check iron areas';
        console.warn(`[gpufit] iron ${index + 1}: ${detail}`);
        window.dispatchEvent(new CustomEvent('cloth-iron-warning', { detail }));
        return [];
      }
    });
  // Permanent presses come after the authored turns, before the
  // temporary seam and fold contacts that are released at closure.
  const earlyPressStart = pack.termCount;
  const earlyPresses = bindPresses(
    allPresses.filter((p) => p.beforePlay),
    pack.positions,
  );
  if (earlyPresses.length) pack = holdPreFolds(pack, earlyPresses, layerPressure);
  const supportStart = pack.termCount;
  const overlaps = folds
    ? seamSupports(
        pack,
        parsed.panels,
        parsed.seams ?? [],
        foldLines,
        SELF_GAP + thicknessMm! / 1000,
      )
    : [];
  if (overlaps.length) {
    pack = supportOverSeams(pack, overlaps, layerPressure, SELF_GAP);
    console.info(`[gpufit] pre-fold: ${overlaps.length} contacts across seams`);
  }
  const preFoldStart = pack.termCount;
  const grips = folds
    ? preFoldGrips(pack, parsed.panels, foldLines, SELF_GAP + thicknessMm! / 1000, !!profile)
    : [];
  if (grips.length) {
    pack = holdPreFolds(pack, grips, layerPressure);
    console.info(`[gpufit] pre-fold: holding ${grips.length} pairs until seam closure`);
  }
  // A temporary support over the same patch must not hold it open.
  if (earlyPresses.length) syncPressGaps(pack.terms, pack.termCount, earlyPresses);
  const preBent = foldLines.some((line) => line.preFold && line.angle > 0);
  // Only the assembly knows which separate surfaces start on the
  // intended side of one another. Keep these contacts while sewing,
  // even without a multi-panel fold or any temporary fold supports.
  const sewingLayers = parsed.sewingLayers ?? [];
  const guarded = sewingLayers.length > 0;
  const selfGap =
    pack.layerPairs?.length || preBent || guarded || earlyPresses.length ? SELF_GAP : 0;
  const tacks = [...(parsed.facingTacks ?? []), ...(parsed.layerTacks ?? [])];
  const ordered =
    guarded ||
    preBent ||
    earlyPresses.length > 0 ||
    ((fastenings.length > 0 || tacks.length > 0) && selfGap > 0);
  if (ordered && fastenings.length) {
    const n = closureClearance(
      pack.terms,
      pack.manifest?.closures ?? pack.closures ?? [],
      pack.layerPairs ?? [],
      SELF_GAP,
      pack.indices,
    );
    console.info(`[gpufit] ${n} fastenings with clearance`);
  }
  // The body is the distance field: the package's own first-step contact candidates (kinds 10..13)
  // are switched off, as the picture lane and the core's demo do.
  const words = new Uint32Array(pack.terms);
  for (let t = 0; t < words.length / 20; t++)
    if (words[20 * t + 4]! >= 10 && words[20 * t + 4]! <= 13) words[20 * t + 5] = 0;

  const openingMode = import.meta.env.DEV ? query.get('fitRelease') : null;
  const trackOpening =
    (openingMode === 'live' || openingMode === 'load' || openingMode === 'replay') &&
    ordered &&
    measured &&
    !parentPass &&
    !subdivisionParent &&
    !guarded &&
    !warm &&
    !restored &&
    !parsed.pieceHolds &&
    !allPresses.length &&
    !speed.enabled &&
    !parsed.layerTacks?.some((t) => t.afterOperation !== undefined) &&
    pack.n === parsed.vertices.length;
  let releasedFit =
    trackOpening && !beforeOpening
      ? openedFastening(buttonRest, lastFit, sceneNow, onBody)
      : undefined;
  // A saved unfastening has no live pose. First sew the unchanged cut
  // with its original joint, then replay the same release as a click.
  // This pass never publishes a draggable rest or installs a temporary fit.
  let started = false;
  if (
    trackOpening &&
    priorClosures &&
    !releasedFit &&
    !beforeOpening &&
    parsed.buttonHeads?.length &&
    preBent &&
    !query.has('gpuframes')
  ) {
    emit(start);
    started = true;
    const prior = await run(
      id,
      session,
      JSON.stringify({
        ...parsed,
        originalGripAreaM2,
        closures: priorClosures,
      }),
      emit,
      undefined,
      true,
    );
    if (session.ended) return;
    previousSteps = prior?.frames ?? 0;
    if (prior?.rest) {
      releasedFit = openedFastening(prior.rest, prior.rest.fit, sceneNow, onBody);
    }
    if (releasedFit) console.info('[gpufit] replaying saved release after sewing');
    else console.warn('[gpufit] no quiet fastening pose, sewing the open pattern');
  }

  const baked = earlyField ?? (await prepareField());
  if (session.ended || !baked) return;
  const { device, field } = baked;
  pack.body = field;
  // A full fold brings otherwise distant faces right next to each other.
  // Exclude the bend itself, not both faces out to the default seam radius.
  const contactWidths =
    folds?.lines.flatMap((f, i) =>
      foldLines[i]?.preFold && f.widthMm > 0 ? [f.widthMm / 1000] : [],
    ) ?? [];
  // A return in one piece already has support across its two turns.
  // Reserve the extra early contact search for independent layers.
  const stacked = foldLines.filter((l) => l.preFold && l.panels.length > 1 && l.angle);
  const staged = stacked.length > 0 && grips.length > 0 && !warm;
  const earlyContacts = staged || (guarded && !warm);
  // A pair of layer ranges only joins distinct panels. A return fold
  // on one panel can also cross itself before the sewing targets meet.
  const returns =
    import.meta.env.DEV &&
    guarded &&
    !warm &&
    ['single', 'spans'].includes(query.get('fitFoldContact') ?? '')
      ? foldLines.filter((l) => l.preFold && l.panels.length === 1 && l.angle)
      : [];
  const sewingFolds = staged ? [...stacked, ...returns] : returns;
  if (returns.length)
    console.info('[gpufit] single-panel folds in early contact: ' + returns.length);
  if (guarded && !warm)
    console.info(`[gpufit] early layer contacts: ${sewingLayers.length} groups`);
  const trial = eligible && staged && ordered && !guarded;
  // Independent layers already use ordered contacts from the first step.
  // Share the broad phase and scheduling only. Keep the assembly's own
  // travel, delayed stitches, masses and quiet test on both mesh sizes.
  const parallelLayers =
    import.meta.env.DEV &&
    guarded &&
    !warm &&
    !restored &&
    !parsed.pieceHolds &&
    !query.has('gpuframes') &&
    query.get('fitSpeed') === 'staged' &&
    query.get('fitCells') === 'parallel';
  let assemblyGroups = releasedFit?.assemblyGroups ?? 0;
  buttonRest = undefined;
  const resumed: typeof candidate =
    subdivision && ordered && measured
      ? {
          fit: { scene: sceneNow, world: subdivision.world, body: onBody },
          edgeContact: subdivision.edgeContact,
          groups: [],
        }
      : releasedFit ?? (trial ? candidate : undefined);
  foldHistory = undefined;
  const restGroups = resumed?.groups.slice() ?? [];
  const earlySweeps = trial && speed.earlySweeps && !resumed;
  const localSearch = parallelLayers || (trial && speed.local);
  const seams = (parsed.seams ?? []).flatMap(({ pairs }) => pairs);
  // step.wgsl caps the adaptive search radius at four times contact.
  // Limit it to the layer gap while already folded plies are sliding.
  // With relaxation below half, opposite moves cannot span that gap.
  const sewingContact = ordered ? Math.min(CONTACT, selfGap / 4) : CONTACT;
  let resumePose: Float32Array<ArrayBuffer> | undefined;
  if (ordered) {
    if (resumed) {
      // Rebuild every rest term from the edited pattern, in the same order
      // as the cold solve. Only the live positions go on the device later.
      releasePreFolds(pack.terms, preFoldStart, selfGap);
      const clothMass = new Float32Array(measured!);
      for (const [index, group] of restGroups.entries()) {
        // Contacts acquired after sewing used the real drape mass.
        if (releasedFit && index === assemblyGroups) pack.masses.set(clothMass);
        pack = supportCrossings(pack, group, layerPressure, SELF_GAP);
      }
      pack.masses.set(clothMass);
      // Material coordinates stay in the pack. The head and the first
      // solver step must see the same local pose, including any last grip.
      resumePose = (pack.positions as Float32Array).slice();
      const pose = releasedFit?.world ?? resumed.fit.world;
      for (let i = 0; i < pack.n; i++)
        for (let k = 0; k < 3; k++) resumePose[4 * i + k] = pose[3 * i + k]! - pack.origin[k];
      if (releasedFit && parsed.buttonHeads?.length) {
        const start = pack.termCount;
        pack = openedHeads(
          pack,
          resumePose,
          parsed.panels,
          parsed.buttonHeads,
          parsed.closures ?? [],
          (panel) => panelThicknessMm(panel, parsed.options, thicknessMm),
          layerPressure,
          SELF_GAP,
        );
        capCount += pack.termCount - start;
        console.info('[gpufit] open button contacts: ' + (pack.termCount - start));
      }
      warm = releasedFit
        ? 'opened fastening on settled cloth'
        : subdivision
          ? 'sewn parent mesh'
          : 'small contour edit with settled folds';
    }
    pack.order = contactOrder(pack.order, pack.n);
    pack.colorRanges = [snapshotRange(pack.n), ...pack.colorRanges];
  }
  const shaders = ordered
    ? {
        ...SHADERS,
        vbd: contactPositions(staged && overlaps.length ? travelingContactShader(vbd) : vbd),
        selfcontact: orderedContacts(
          earlyContacts
            ? sewingContacts(
                selfcontact,
                parsed.panels,
                sewingFolds,
                preFoldStart + grips.length,
                sewingLayers,
              )
            : selfcontact,
        ),
      }
    : SHADERS;
  if (import.meta.env.DEV && ordered && query.get('fitCompression') === 'axial') {
    shaders.vbd = compressionResistance(shaders.vbd);
    console.info('[gpufit] axial compression resistance');
  }
  if (capCount) shaders.vbd = capSupportShader(shaders.vbd);
  for (const group of restGroups) {
    if (group.every((edge) => 'side' in edge))
      shaders.selfcontact = crossingSides(shaders.selfcontact, group, seams);
  }
  if (earlyPresses.length)
    shaders.selfcontact = ironClearance(shaders.selfcontact, earlyPressStart, earlyPresses.length);
  if (localSearch) shaders.selfcontact = guardedFittingGrid(shaders.selfcontact);
  const parallelGrid =
    parallelLayers ||
    !!(
      profile &&
      localSearch &&
      (shoulder || resumed?.restGradient) &&
      query.get('fitCells') === 'parallel'
    );
  if (parallelGrid) {
    shaders.selfcontact = parallelFittingGrid(shaders.selfcontact);
    console.info('[gpufit] parallel cell ranges');
  }
  const tips =
    earlySweeps &&
    localSearch &&
    query.get('fitTips') === 'steady' &&
    !denseFittingMesh() &&
    stepsPerFrame === 2 &&
    SEND_EVERY === 4 &&
    !query.has('gpuframes')
      ? fastSettling(
          shaders.vbd,
          freeFoldTips(pack.indices, sceneNow.vertices, seams, parsed.panels, stacked),
          device.queue,
        )
      : undefined;
  if (tips) shaders.vbd = tips.shader;
  const initialShaders =
    resumed && restGroups.length ? { ...shaders, vbd: settledContacts(shaders.vbd) } : shaders;
  const delayed =
    !resumed && parsed.layerTacks?.some((t) => t.afterOperation !== undefined)
      ? stagedStitches(pack, parsed.seams ?? [], parsed.layerTacks)
      : undefined;
  const surface = gripSurface(pack.indices, pack.masses, parsed.closures, {
    panels: parsed.panels,
    source: parsed.fabric?.sourcePanelVertices,
    originalAreaM2: originalGripAreaM2,
    uv: pack.uv,
  });
  let solver = await ClothSolver.create(device, pack, initialShaders, {
    sweepMask: shoulder?.mask,
    parallelGrid,
    grabs: surface.capacity,
    settings: {
      ...(pack.settings ?? {}),
      iterations: dense ? DENSE_ITERATIONS : ITERATIONS,
      dt: 1 / 60 / stepsPerFrame,
      // checkRest counts elapsed 1/60 s frames, just like the Play loop.
      // Keep the solver's motion test, but do not stop at its earlier default.
      quietLimit: FRAME_LIMIT,
      // cloth against cloth for a shirt with a placket (as the core's stand): 1.5 mm, from when the seams close
      selfGap,
      ...(contactWidths.length ? { selfExclude: Math.min(...contactWidths) } : {}),
      ...(guarded ||
      (contactWidths.length && (staged || !parsed.seams?.some((s) => s.pairs.length)))
        ? { selfStart: 'now' }
        : {}),
      ...(guarded && !warm ? { selfSewing: true } : {}),

      // movement bound of one step (the core's shirt runs): past the pair search the cloth trembles
      contact: sewingContact,
      ...(resumed
        ? {
            selfStart: 'now',
            selfGrid: 1,
            contact: selfGap / 2,
            strainLimit: STRAIN_LIMIT,
            bodyFriction,
            edgeContact: resumed.edgeContact,
          }
        : {}),
    },
  });

  const search = localSearch ? fittingSearch(solver.settings) : undefined;
  if (search) {
    if (resumed) solver.configure(search.settled);
    console.info(
      `[gpufit] local search radii in m: ${search.sewing.selfReach}, ${search.settled.selfReach}`,
    );
  }
  // the solver sets each bend term's weight cap when it starts; a pressed fold goes without it
  if (uncap.length) {
    uncapFoldHinges(pack.terms, uncap);
    device.queue.writeBuffer(solver.terms, 0, pack.terms);
  }
  const logFoldRise = (when: string, at: Float64Array) => {
    if (folds)
      console.info(
        `[gpufit] fold ${when}: ${foldRise(at, folds)
          .map(
            ({ id, rise, back, ends }) =>
              `${id} edge ${(rise * 1000).toFixed(1)} mm above the neck side` +
              ` (back ${(back * 1000).toFixed(1)}, ends ${(ends * 1000).toFixed(1)})`,
          )
          .join('; ')}`,
      );
  };
  const n = pack.n as number;
  const keep = (world: Float64Array) =>
    (lastFit = {
      scene: sceneNow,
      world: Float32Array.from(world.subarray(0, 3 * parsed.vertices.length)),
      body: onBody,
    });
  const positions = (world: Float64Array) => {
    const out: number[][] = new Array(n);
    for (let i = 0; i < n; i++) out[i] = [world[3 * i]!, world[3 * i + 1]!, world[3 * i + 2]!];
    return out;
  };
  const seamGap = (world: Float64Array) => {
    let gap = 0;
    for (const [a, b] of seams) {
      const d = Math.hypot(
        world[3 * a]! - world[3 * b]!,
        world[3 * a + 1]! - world[3 * b + 1]!,
        world[3 * a + 2]! - world[3 * b + 2]!,
      );
      if (d > gap) gap = d;
    }
    return gap;
  };
  let staticGuess: Float32Array<ArrayBuffer> | undefined;
  const advance = (watch = true, relax = false) => {
    // When the whole cloth has slowed to the quiet threshold, start
    // sweeps from the last position. Keep the gravity load in the target.
    // A valid zero acceleration suppresses the initial free-fall guess.
    if (relax && !staticGuess) {
      staticGuess = new Float32Array(4 * pack.n);
      for (let i = 3; i < staticGuess.length; i += 4) staticGuess[i] = 1;
    }
    const batch = relax ? 1 : stepsPerFrame;
    for (let i = 0; i < stepsPerFrame; i += batch) {
      const commands = device.createCommandEncoder();
      if (relax && staticGuess) {
        if (tips?.flowing) tips.resetTips(commands, solver.velocity);
        else {
          commands.clearBuffer(solver.velocity);
        }
        device.queue.writeBuffer(solver.history, 0, staticGuess);
      }
      solver.encodeSteps(commands, batch);
      device.queue.submit([commands.finish()]);
    }
    if (watch) void solver.watchSeams();
  };
  const waitWhilePaused = () =>
    session.paused && !session.ended
      ? new Promise<void>((resolve) => (session.resume = resolve))
      : undefined;

  if (parentPass) console.info(`[gpufit] sewing on ${n} parent vertices`);
  else console.info(`[gpufit] ${n} cloth vertices on the GPU, ${pack.termCount} terms`);
  if (warm) console.info(`[gpufit] warm start: ${warm}`);
  if (!subdivisionParent && !beforeOpening && !started) emit(start);
  const t0 = performance.now();
  const fitStart = subdivisionParent || started ? preparedAt : t0;
  let sent = -1;
  if (resumePose) device.queue.writeBuffer(solver.positionBuffer, 0, resumePose);
  // Remove only a component already present before this contour edit.
  // Measuring the load on the edited cut would also cancel the edit itself.
  const resumeSweep = releasedFit ? gripSweep : restSweep;
  let referenceGradient = profile || releasedFit ? resumed?.restGradient : undefined;
  if (referenceGradient) {
    await solver.rememberRest(resumeSweep, referenceGradient);
    if (session.ended) return;
    console.info(
      releasedFit
        ? '[gpufit] opened with the previous rest gradient'
        : '[gpufit] resumed with the cold rest gradient',
    );
  }
  let world = await solver.readWorld();
  // `gpuframes` caps the fit for checks on a slow (software) adapter.
  const limit = Number(query.get('gpuframes')) || FRAME_LIMIT;
  // Minimum movement ball of the contact integrator (step.wgsl).
  // The sewn state uses the original terms, including after a mouse grab.
  let held: ReturnType<typeof temporaryPlacement> | undefined;
  let waiting = resumed ? undefined : parsed.pieceHolds;
  const localPositions = () => {
    const local = (pack.positions as Float32Array).slice();
    for (let i = 0; i < n; i++)
      for (let axis = 0; axis < 3; axis++)
        local[4 * i + axis] = world[3 * i + axis]! - pack.origin[axis];
    return local;
  };
  let beforeHold: Float32Array<ArrayBuffer> | undefined;
  const holdPieces = (frame: number) => {
    if (!waiting) return;
    try {
      beforeHold = localPositions();
      held = temporaryPlacement(
        { positions: beforeHold, terms: pack.terms },
        parsed.panels,
        waiting,
      );
      solver.wake();
      if (held.fixed.length) device.queue.writeBuffer(solver.positionBuffer, 0, held.positions);
      if (held.changed) device.queue.writeBuffer(solver.terms, 0, held.terms);
      console.info(
        `[gpufit] holding ${held.fixed.length} pieces, ${held.changed} stiffened terms at frame ${frame}`,
      );
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : 'check held pieces';
      window.dispatchEvent(new CustomEvent('cloth-iron-warning', { detail }));
    }
    waiting = undefined;
  };
  const releasePieces = (frame: number) => {
    if (!held || !beforeHold) return;
    // A frozen vertex never left its laid position. Restore its original
    // pin bit without touching positions of any free neighbouring piece.
    for (const { vertexStart, vertexCount } of held.fixed) {
      const range = beforeHold.subarray(4 * vertexStart, 4 * (vertexStart + vertexCount));
      device.queue.writeBuffer(solver.positionBuffer, range.byteOffset, range);
    }
    if (held.changed) device.queue.writeBuffer(solver.terms, 0, pack.terms);
    held = undefined;
    beforeHold = undefined;
    solver.wake();
    console.info(`[gpufit] pieces released at frame ${frame}`);
  };
  const sewing =
    ordered && !warm
      ? sewingPath(
          pack,
          2 * sewingContact * Number(solver.settings.relaxation) * stepsPerFrame,
          seams,
          staged || !preBent,
          // A pre-folded assembly is already supported. On a flat layout
          // close the through-stitches together with their perimeter.
          preBent
            ? tacks.filter((t) => t.withSeam)
            : delayed
              ? [
                  ...(parsed.facingTacks ?? []),
                  ...(parsed.layerTacks ?? []).filter((t) => t.afterOperation === undefined),
                ]
              : tacks,
          shoulder?.travel,
        )
      : undefined;
  if (sewing?.together) console.info(`[gpufit] stitches travelling with seams: ${sewing.together}`);
  const carry =
    staged &&
    sewing &&
    travelOverSeams(pack, supportStart, overlaps, SELF_GAP + thicknessMm! / 1000);
  const gravity = solver.settings.gravity as number[];
  const sliding = solver.settings.selfFriction;
  if (earlyContacts && !resumed) solver.configure({ selfFriction: 0 });
  // Once the target reaches zero the edges can still be apart. Match
  // watchSeams' physical test on the last readback before removing support.
  const closedEnough = () => {
    if (!earlyContacts || !seams.length) return true;
    if (sewing && sent < sewing.frames) return false;
    const gaps = seams
      .map(([a, b]) =>
        Math.hypot(
          world[3 * a]! - world[3 * b]!,
          world[3 * a + 1]! - world[3 * b + 1]!,
          world[3 * a + 2]! - world[3 * b + 2]!,
        ),
      )
      .sort((a, b) => a - b);
    const rank = Math.min(
      gaps.length - 1,
      Math.floor(Number(solver.settings.selfSeamShare) * gaps.length),
    );
    return gaps[rank]! < Number(solver.settings.selfSeamGap);
  };
  let selfOnAt = resumed ? 1 : 0,
    relax = !!resumed;
  const finishSewing = (frame: number, stalled: boolean) => {
    selfOnAt = frame;
    if (earlySweeps && !stalled) solver.configure({ iterations: ITERATIONS });
    if (carry) device.queue.writeBuffer(solver.terms, carry.sliding.byteOffset, carry.sliding);
    if (grips.length) {
      const released = releasePreFolds(pack.terms, preFoldStart, selfGap);
      device.queue.writeBuffer(solver.terms, released.byteOffset, released);
      solver.wake();
      if (stalled)
        console.warn(
          '[gpufit] pre-fold: temporary supports stalled the seams, released for settling',
        );
      else console.info('[gpufit] pre-fold: released at seam closure');
    }
    // sewing pulls seam edges far past their length on purpose: the stretch limit waits for the seams
    solver.configure({
      strainLimit: STRAIN_LIMIT,
      bodyFriction,
      // Once the supports come off, a fresh candidate list must see
      // both sides of the fold at the start of each physical step.
      ...(earlyContacts ? { selfFriction: sliding, selfGrid: 1 } : {}),
      ...(guarded ? { selfSewing: false } : {}),
      ...search?.settled,
      ...(ordered ? { contact: selfGap / 2 } : {}),
    });
    console.info(
      `[gpufit] ${stalled ? 'supports released' : 'seams closed'}, cloth-on-cloth and the stretch limit on at frame ${frame}, ${(performance.now() - t0).toFixed(0)} ms`,
    );
  };
  // Unless requested at placement, wait for both painted regions to
  // reach one another after sewing and free settling.
  let pressed = pack,
    nextShader = shaders.selfcontact;
  const supported = new Set<string>();
  for (const group of restGroups) for (const edge of group) supported.add(edge.key);
  let beforeRim: Float32Array | undefined, closedRim: Float32Array | undefined;
  let useAssemblyPressure = false;
  const settleLayers = async (presses?: readonly LayerPress[], reach = 0) => {
    const local = localPositions();
    let keepContactSides = !!(reach || presses);
    const held = bindPresses(presses ?? [], local);
    if (held.length) {
      // Keep every edge guard already in the drape. Only the original
      // vertex-face contacts use the material clearance of the press.
      const firstPress = pressed.termCount;
      pressed = holdPreFolds(pressed, held, layerPressure);
      syncPressGaps(pressed.terms, pack.termCount, held);
      nextShader = ironClearance(nextShader, firstPress, held.length);
    } else if (presses) {
      return false;
    } else {
      // A separating edge can meet the next triangle as it slides.
      // Grow a finite active set. Never apply the same support twice.
      const contacts = crossedEdges(
        local,
        pack.indices,
        parsed.panels,
        pack.layerPairs ?? [],
        fastenings,
        reach,
      );
      if (!reach && beforeRim && closedRim) {
        const rim = collarRim(
          parsed,
          pack.indices,
          fastenings,
          foldLines,
          beforeRim,
          closedRim,
          local,
          SELF_GAP,
        );
        contacts.push(...rim);
        console.info(`[gpufit] collar edge contacts: ${rim.length}`);
        beforeRim = closedRim = undefined;
      }
      if (!reach && !drapeMasses && !contacts.length) {
        const plies = crossedPlies(
          local,
          pack.indices,
          parsed.panels,
          pack.layerPairs ?? [],
          sewnLayers,
          seams,
        );
        if (plies.length) {
          keepContactSides = true;
          console.info(`[gpufit] sewn layer crossings: ${plies.length}`);
          // Several incident edges can all appear reversed around
          // one pierced corner. Correct its remembered side first.
          const corners = plies.filter((p) => 'side' in p && !supported.has(p.key));
          contacts.push(...(corners.length ? corners : plies));
        }
      }
      if (!reach && !drapeMasses && !contacts.length && thicknessMm) {
        const touching = hingeSupports(local, pack.terms, parsed.panels, (panel) =>
          panelThicknessMm(panel, parsed.options, thicknessMm),
        );
        const extra = touching.filter((edge) => !supported.has(edge.key));
        if (extra.length) {
          keepContactSides = true;
          console.info(`[gpufit] opposite edges at hinges: ${extra.length}`);
          contacts.push(...extra);
        }
      }
      if (!reach && !drapeMasses && !contacts.length) {
        const margins = crossedMargins(local, pack.indices, parsed.panels, fastenings);
        if (margins.length) {
          keepContactSides = true;
          console.info(`[gpufit] crossed margin edges: ${margins.length}`);
          contacts.push(...margins);
        }
      }
      const fresh = contacts.filter((contact) => !supported.has(contact.key));
      const segments = fresh.filter((contact) => 'direction' in contact);
      const edges = segments.length ? segments : fresh;
      if (!edges.length) {
        if (!reach && contacts.length)
          console.warn(`[gpufit] unresolved edge pairs: ${contacts.length}`);
        return false;
      }
      for (const edge of edges) supported.add(edge.key);
      if (edges.every((edge) => 'side' in edge))
        nextShader = crossingSides(nextShader, edges, seams);
      if (shoulder && useAssemblyPressure) {
        // Keep the original pressure scale across solver rebuilds. Only
        // the inertia comes from the measured drape mass during settling.
        pressed = supportCrossings(
          { ...pressed, masses: shoulder.assemblyMass },
          edges,
          layerPressure,
          SELF_GAP,
        );
        pressed.masses = pack.masses;
      } else {
        pressed = supportCrossings(pressed, edges, layerPressure, SELF_GAP);
      }
      if (trackOpening && drapeMasses) assemblyGroups++;
      if (trial || trackOpening) restGroups.push(edges);
      console.info(`[gpufit] edge pairs: ${edges.length}`);
    }
    if (ordered) {
      pressed.order = contactOrder(pressed.order, pressed.n);
      pressed.colorRanges = [snapshotRange(pressed.n), ...pressed.colorRanges];
    }
    // Preserve the material rest configuration and original bend weights.
    // Only the state on the device starts from the draped positions.
    const next = await ClothSolver.create(
      device,
      pressed,
      {
        ...shaders,
        // Only after sewing and the first rest, when the new solver
        // starts directly from the accepted positions without inertia.
        vbd: settledContacts(shaders.vbd),
        selfcontact: nextShader,
      },
      { parallelGrid, grabs: surface.capacity, settings: { ...solver.settings, selfStart: 'now' } },
    );
    if (session.ended) return false;
    if (uncap.length) {
      uncapFoldHinges(pressed.terms, uncap);
      device.queue.writeBuffer(next.terms, 0, pressed.terms);
    }
    device.queue.writeBuffer(next.positionBuffer, 0, local);
    if (keepContactSides) next.inheritContactSides(solver);
    if (referenceGradient && !reach) {
      await next.rememberRest(resumeSweep, referenceGradient);
      if (session.ended) return false;
    }
    solver.dispose();
    solver = next;
    tips?.bind(solver);
    relax = true;
    return true;
  };
  let drapeMasses = measured && !resumed ? new Float32Array(measured) : undefined;
  let pending = parsed.ironPresses?.filter((p) => !p.beforePlay);
  const checkCrossings =
    ordered && (fastenings.length > 0 || sewnLayers.some((r) => r.source === 'set' && !r.turned));
  const spent = { gpu: 0, read: 0, emit: 0, encode: 0, pause: 0, rest: 0 };
  const spentLine = (lastFrame: number) => {
    const frames = lastFrame - firstFrame;
    return `per frame: wall ${((performance.now() - t0) / frames).toFixed(1)} ms, gpu wait ${(spent.gpu / frames).toFixed(1)}, read back ${(spent.read / frames).toFixed(1)}, to screen ${(spent.emit / frames).toFixed(1)}, encode ${(spent.encode / frames).toFixed(1)}, pause check ${(spent.pause / frames).toFixed(1)}, rest check ${(spent.rest / frames).toFixed(1)}`;
  };
  // A resumed fit has no moving stitches. Wait for the motion counter
  // before giving the frame to the renderer. The next batch can then
  // start while the page draws the last sample, also after a local edit.
  const queueResume = !!(profile && resumed && !sewing && !delayed);
  const checkpointKey =
    parallelLayers &&
    query.get('fitStart') === 'checkpoint' &&
    delayed &&
    sewing &&
    search &&
    !staged &&
    !shoulder &&
    !resumed &&
    !carry
      ? await stitchKey(scene, denseFittingMesh(), device)
      : undefined;
  if (session.ended) return;
  let firstFrame = 0;
  let capturePending = !!checkpointKey;
  if (
    checkpointKey &&
    delayed &&
    sewing &&
    acceptsStitches(
      lastStitches,
      checkpointKey,
      solver,
      sewing.frames,
      SEND_EVERY,
      limit,
      stepsPerFrame,
    )
  ) {
    const saved = lastStitches;
    delayed.restoreClosed();
    finishSewing(saved.firstContact, false);
    device.queue.writeBuffer(solver.terms, 0, pack.terms);
    restoreStitches(device, solver, saved, stepsPerFrame);
    firstFrame = saved.frame;
    capturePending = false;
    console.info(`[gpufit] continued after layer stitches at frame ${firstFrame}`);
  }
  const showFrame = (frame: number) => {
    if (parentPass) return parentPass(frame, world, seamGap(world));
    const start = performance.now();
    emit({
      type: 'frame',
      step: previousSteps + frame,
      phase: 'drape',
      positions: positions(world),
      maxSeamGapM: seamGap(world),
    });
    spent.emit += performance.now() - start;
  };
  for (let frame = firstFrame + 1; frame <= limit && !session.ended; frame++) {
    let tick = performance.now();
    // A real pause or a pending seam watch must still yield.
    if ((!shoulder && !queueResume && !parallelLayers) || session.paused || !solver.selfActive)
      await waitWhilePaused();
    spent.pause += performance.now() - tick;
    if (session.ended) return;
    tick = performance.now();
    if (sewing && frame <= sewing.frames) {
      if (shoulder) {
        const passes = shoulder.passes(frame, sewing.frames);
        if (passes) solver.configure(passes);
      }
      if (earlySweeps) {
        if (frame === 1) solver.configure({ iterations: ITERATIONS });
        if (frame === Math.max(1, sewing.frames - 16))
          solver.configure({ iterations: DENSE_ITERATIONS });
      }
      // Travel is prescribed motion. Its duration must not consume
      // the settling budget, even on a widely spaced initial layout.
      if (frame === sewing.frames) solver.wake();
      const { buffer, closed } = sewing.at(frame);
      device.queue.writeBuffer(solver.terms, sewing.offset, buffer);
      solver.configure({ gravity: gravity.map((g) => g * closed), ...search?.sewing });
      if (carry) device.queue.writeBuffer(solver.terms, carry.sliding.byteOffset, carry.at(closed));
    }
    if (
      delayed?.moving &&
      delayed.advance((offset, row) => device.queue.writeBuffer(solver.terms, offset, row))
    )
      solver.wake();
    if (held && frame === limit) releasePieces(frame);
    advance(!sewing || frame >= sewing.frames, relax || !!held);
    spent.encode += performance.now() - tick;
    if (
      selfOnAt === 0 &&
      solver.selfActive &&
      (!sewing || frame >= sewing.frames) &&
      closedEnough()
    ) {
      finishSewing(frame, false);
    }
    if (frame % SEND_EVERY && frame !== limit) continue;
    if (frame % 100 === 0)
      console.info(
        `[gpufit] frame ${frame} at ${(performance.now() - t0).toFixed(0)} ms, ${spentLine(frame)}`,
      );
    let mark = performance.now();
    await device.queue.onSubmittedWorkDone();
    spent.gpu += performance.now() - mark;
    mark = performance.now();
    world = await solver.readWorld();
    spent.read += performance.now() - mark;
    mark = performance.now();
    sent = frame;
    if (shoulder && sewing) {
      const fullAt = sewing.frames - shoulder.fullLead;
      if (frame <= fullAt && frame + SEND_EVERY > fullAt) beforeRim = localPositions();
      if (beforeRim && !closedRim && frame >= sewing.frames) closedRim = localPositions();
    }
    // A stage change can continue before checkRest. Publish those frames
    // immediately. Otherwise the renderer can work during the next batch
    // instead of blocking the read of this frame's motion counter.
    const moving = (sewing && frame < sewing.frames) || delayed?.moving;
    const queueFrame = queueResume || (parallelLayers && !moving && delayed?.pending === undefined);
    if (!queueFrame) showFrame(frame);
    mark = performance.now();
    if (moving) continue;
    if (delayed?.pending !== undefined) {
      const stage = delayed.begin(
        world,
        localPositions,
        Number(solver.settings.selfSeamGap),
        Number(solver.settings.selfSeamShare),
        2 * sewingContact * Number(solver.settings.relaxation) * stepsPerFrame,
      );
      if (stage) {
        console.info(
          `[gpufit] ${stage.count} layer stitches after operation ${stage.operation} at frame ${frame}, travel ${stage.frames}`,
        );
        solver.wake();
        continue;
      }
    }
    const rest = await solver.checkRest();
    if (capturePending && checkpointKey && selfOnAt && delayed?.pending === undefined) {
      capturePending = false;
      if (!relax && frame < limit) {
        try {
          const saved = await captureStitches(device, solver, checkpointKey, frame, selfOnAt);
          if (session.ended) return;
          if (saved) {
            lastStitches = saved;
            console.info(
              `[gpufit] saved layer stitches at frame ${frame} (${saved.data.byteLength} bytes)`,
            );
          }
        } catch (reason) {
          if (session.ended) return;
          console.warn('[gpufit] cannot save layer stitches', reason);
        }
      }
    }
    if (queueFrame) {
      if (session.ended) return;
      const readTime = performance.now() - mark;
      spent.rest += readTime;
      showFrame(frame);
      mark = performance.now();
    }
    // Measure a fresh quiet window at full precision before any rest
    // decision, contact rebuild, or change of mass.
    if (
      earlySweeps &&
      selfOnAt &&
      solver.quietRun > 0 &&
      Number(solver.settings.iterations) < DENSE_ITERATIONS
    ) {
      solver.configure({ iterations: DENSE_ITERATIONS });
      solver.wake();
      continue;
    }
    if (
      shoulder &&
      drapeMasses &&
      selfOnAt &&
      frame > selfOnAt &&
      frame <= selfOnAt + SEND_EVERY &&
      !relax &&
      solver.quietRun === 0 &&
      rest !== 'resting' &&
      solver.selfActive
    ) {
      // Switch at the first free-fall readback. The next begin() fills
      // start.xyz with live positions. Leave position and velocity alone.
      const startMass = new Float32Array(4 * n);
      for (let i = 0; i < n; i++) startMass[4 * i + 3] = drapeMasses[i]!;
      device.queue.writeBuffer(solver.start, 0, startMass);
      pack.masses.set(drapeMasses);
      drapeMasses = undefined;
      useAssemblyPressure = true;
      solver.wake();
      console.info(`[gpufit] drape mass on at frame ${frame}`);
      continue;
    }
    if (ordered && selfOnAt && solver.quietRun > 0) relax = true;
    if (
      tips &&
      relax &&
      selfOnAt &&
      drapeMasses &&
      !restGroups.length &&
      !waiting &&
      !held &&
      delayed?.pending === undefined &&
      tips.advance(solver, frame, rest, limit)
    )
      continue;
    spent.rest += performance.now() - mark;
    if (rest === 'resting') {
      // If the seams cannot close against provisional supports, a quiet
      // or exhausted held solve is not an assembled garment. Remove the
      // supports and let the normal contact solve use its own rest test.
      if (earlyContacts && !selfOnAt && solver.selfActive) {
        finishSewing(frame, true);
        continue;
      }
      if (held) {
        releasePieces(frame);
        continue;
      }
      if (delayed?.pending !== undefined)
        throw Error('Open supporting seam at operation ' + delayed.pending);
      if (!solver.settings.edgeContact && frame < limit) {
        const { count, deepest } = piercedChords(pack.terms, world, field);
        if (count) {
          console.info(
            `[gpufit] edge contact: ${count} midpoints, deepest ${(deepest * 1000).toFixed(2)} mm`,
          );
          solver.configure({ edgeContact: true });
          tips?.bind(solver);
          solver.wake();
          relax = true;
          continue;
        }
      }
      if (checkCrossings && frame < limit && (await settleLayers())) continue;
    }
    // A slow frame can still have crossed fastened panels. Keep them
    // free until the normal contact pass above can untangle them.
    // Once there are no new supports, run the hold for its own quiet
    // window and recheck contacts in the original material on release.
    if (
      waiting &&
      delayed?.pending === undefined &&
      frame < limit &&
      (selfOnAt || !selfGap) &&
      solver.quietRun > 0
    ) {
      if (
        checkCrossings &&
        rest !== 'resting' &&
        crossedEdges(
          localPositions(),
          pack.indices,
          parsed.panels,
          pack.layerPairs ?? [],
          fastenings,
        ).length
      )
        continue;
      holdPieces(frame);
      if (held) continue;
    }
    if (rest === 'resting') {
      if (drapeMasses && frame < limit) {
        // Keep all active contacts. The fourth component of start is
        // mass, not the pin flag in the live position buffer.
        tips?.finish(solver, frame);
        pack.masses.set(drapeMasses);
        const startMass = localPositions();
        for (let i = 0; i < n; i++) startMass[4 * i + 3] = drapeMasses[i]!;
        device.queue.writeBuffer(solver.start, 0, startMass.subarray(0, 4 * n));
        drapeMasses = undefined;
        solver.wake();
        relax = true;
        console.info('[gpufit] drape mass on at frame ' + frame);
        continue;
      }
      // Press the settled garment, after separating fastened layers
      // and restoring the cloth weight. Recheck crossings after pressing.
      if (pending?.length) {
        const changed = await settleLayers(pending);
        pending = undefined;
        if (changed) continue;
      }
      break;
    }
  }
  if (session.ended) return;
  if (referenceGradient) {
    // The first grip must record the new pose, including any new edge supports.
    solver.forgetRest();
    referenceGradient = undefined;
  }
  tips?.verify(solver);
  if (delayed?.pending !== undefined)
    throw Error('Incomplete layer stitching after operation ' + delayed.pending);
  // the core's own restedBy compares the quiet run with quietSteps unscaled; here in steps of this dt
  const restedBy = () => {
    if (solver.state !== 'resting') return '';
    const { quietSteps, dt } = solver.settings;
    return solver.quietRun >= Number(quietSteps) / (60 * Number(dt)) ? ' by quiet' : ' by limit';
  };
  if (parentPass) {
    const complete = restedBy() === ' by quiet' && (!ordered || selfOnAt) && !waiting && !held;
    const edgeContact = !!solver.settings.edgeContact;
    console.info(
      `[gpufit] parent mesh at frame ${sent}, gap ${(seamGap(world) * 1000).toFixed(2)} mm, transfer ${!!complete}`,
    );
    solver.dispose();
    device.destroy();
    session.device = undefined;
    if (!complete) return;
    return { world, edgeContact };
  }
  // A quiet panel can be caught on the body while one seam is still open.
  // Report the same stations after a tug as at the end of assembly.
  const reportGaps = (force = false) => {
    const gap = Number(solver.settings.selfSeamGap);
    if (!force && seamGap(world) < gap) return;
    const report = openSeams(world, parsed.seams ?? [], gap, Number(solver.settings.selfSeamShare));
    if (force || report.rows.length) console.warn('[gpufit] open seams ' + JSON.stringify(report));
  };
  useAssemblyPressure = false;
  beforeRim = closedRim = undefined;
  reportGaps(restedBy() !== ' by quiet' || (!selfOnAt && grips.length > 0));
  if (waiting || (!selfOnAt && grips.length)) {
    const detail = waiting ? 'piece hold incomplete' : 'check open seams';
    window.dispatchEvent(new CustomEvent('cloth-iron-warning', { detail }));
  }
  console.info(
    `[gpufit] done at frame ${previousSteps + sent}, ${(performance.now() - fitStart).toFixed(0)} ms, seam gap ${(seamGap(world) * 1000).toFixed(2)} mm, ${solver.state}${restedBy()}, ${spentLine(sent)}`,
  );
  logFoldRise('fitted', world);
  for (const pleat of scenePleats(parsed.foldLines ?? [])) {
    const m = pleatMeasure(world, pack, parsed.panels, parsed.seams ?? [], pleat);
    console.info(
      `[gpufit] pleat on ${pleat.panel} at rest: seam ${m.seam} gap ${m.seamMm} mm; ${m.through} of ${m.edges} edges near the creases through the cloth, ${m.squeezed} squeezed under 90%; ${m.turn}`,
    );
  }
  // Measure before a fastening is removed. Measuring after the click
  // would also cancel the change in tension that should open the cloth.
  let openingLoad: Float32Array | undefined;
  if (
    trackOpening &&
    fastenings.length &&
    (openingMode === 'load' || openingMode === 'replay') &&
    restedBy() === ' by quiet' &&
    selfOnAt &&
    !drapeMasses
  ) {
    try {
      openingLoad = await solver.readRestGradient();
    } catch (reason) {
      console.warn('[gpufit] cannot retain resting load for opening', reason);
    }
    if (session.ended) return;
  }
  const openingRest = (fit: typeof lastFit, quiet: boolean): ButtonRest | undefined =>
    trackOpening &&
    fastenings.length &&
    quiet &&
    selfOnAt &&
    !drapeMasses &&
    fit &&
    seamGap(world) < Number(solver.settings.selfSeamGap)
      ? {
          fit,
          world,
          assemblyGroups,
          groups: restGroups.slice(),
          edgeContact: !!solver.settings.edgeContact,
          ...(openingLoad ? { restGradient: openingLoad } : {}),
        }
      : undefined;
  if (beforeOpening) {
    const fit = { scene: sceneNow, body: onBody, world: Float32Array.from(world) };
    const rest = openingRest(fit, restedBy() === ' by quiet');
    const edgeContact = !!solver.settings.edgeContact;
    solver.dispose();
    device.destroy();
    session.device = undefined;
    return { world, edgeContact, frames: sent + 1, rest };
  }
  const rememberButtonRest = (quiet: boolean) => {
    buttonRest = openingRest(lastFit, quiet);
  };
  keep(world);
  rememberButtonRest(restedBy() === ' by quiet');
  if (
    trial &&
    selfOnAt &&
    !drapeMasses &&
    restedBy() === ' by quiet' &&
    seamGap(world) < Number(solver.settings.selfSeamGap) &&
    !piercedChords(pack.terms, world, field).count &&
    !crossedEdges(localPositions(), pack.indices, parsed.panels, pack.layerPairs ?? [], fastenings)
      .length
  ) {
    const restGradient = shoulder ? await solver.readRestGradient() : undefined;
    if (session.ended) return;
    const current = {
      fit: lastFit!,
      groups: restGroups,
      edgeContact: !!solver.settings.edgeContact,
      ...(restGradient ? { restGradient } : {}),
    };
    foldHistory = { reference: resumed ?? current, current };
  }
  restForm = undefined;
  // the rest is kept however the run ended, marked by what ended it: the quiet test fires before
  // equilibrium anyway, and a run cut by the frame limit is still the shirt on the screen
  {
    const byQuiet = restedBy() === ' by quiet';
    const core = solver as unknown as {
      settings: { quiet: number; quietSteps: number; dt: number };
      lastMove: number;
    };
    const { quiet, quietSteps, dt } = core.settings;
    const count = parsed.vertices.length;
    const flat = new Float32Array(2 * count);
    sceneNow.vertices.forEach(({ flat: [u, v] }, i) => flat.set([u, v], 2 * i));
    const triangles = (sceneNow as unknown as { triangles?: number[][] }).triangles ?? [];
    const fabrics = sceneNow.options?.panelFabrics ?? {};
    const form: SavedClothForm = {
      shape: {
        positions: lastFit!.world,
        flat,
        triangles: Uint32Array.from(triangles.flat()),
        panels: sceneNow.panels.map(({ id, vertexStart, vertexCount }) => ({
          id,
          vertexStart,
          vertexCount,
        })),
        settle: {
          reason: byQuiet ? 'rest' : 'step-limit',
          thresholdMm: quiet * 1000,
          windowSteps: quietSteps / (60 * dt),
          steps: previousSteps + sent,
          // the core's last move is per step of dt; the threshold is per 1/60 s
          residualMm: (core.lastMove / (60 * dt)) * 1000,
        },
      },
      build: {
        solverVersion: 'cloth-gpu (vendor)',
        mesher: dense ? 'dense' : 'screen',
        sceneBuilder: '',
        body: onBody,
        fabricByPanel: Object.fromEntries(
          Object.entries(fabrics).map(([id, { preset }]) => [id, preset]),
        ),
      },
    };
    const problem = clothFormShapeProblem(form.shape);
    if (problem) console.info(`[gpufit] the rest is not kept: ${problem}`);
    else restForm = form;
  }
  emit({
    type: 'done',
    step: previousSteps + sent,
    elapsedMs: performance.now() - fitStart,
    maxSeamGapM: seamGap(world),
  });

  // Live cloth: one answer per command, as the module's interactive loop does.
  let stepNumber = previousSteps + sent;
  let pendingGrip: { vertices: number[]; weights: number[]; target: number[] } | null = null;
  let grab: ReturnType<typeof surface.hold> | null = null;
  let resistance: ReturnType<typeof surface.hold> | null = null;
  let remaining = 0;
  function clearResistance(endDamping = false) {
    if (endDamping) resistance?.endDamping();
    else resistance?.release();
    resistance = null;
    remaining = 0;
  }
  let released = false;
  // A step limit can hand an active solve to the screen. Continue
  // with the same prediction until the first grip or a quiet frame.
  let settling = relax;
  let protectEdges = checkCrossings && relax;
  let remember = ordered && relax && restedBy() === ' by quiet';
  for (;;) {
    if (!session.commands.length)
      await new Promise<void>((resolve) => (session.wakeCommands = resolve));
    if (session.ended) return;
    const command = session.commands.shift();
    if (!command) continue;
    const requestId = command.requestId;
    let following:
      | ((world: Float64Array, quiet: number, quietSteps: number) => boolean)
      | undefined;
    try {
      if (command.type === 'begin') {
        const vertices = point3(command.vertices);
        const weights = point3(command.weights);
        const target = point3(command.target);
        if (!vertices || !weights || !target) throw new Error('Invalid cloth grab.');
        // Picking a point takes no simulation time. A click without
        // motion must not wake the solver or invalidate the saved fit.
        if (pendingGrip || grab) throw new Error('Already holding the cloth.');
        clearResistance();
        pendingGrip = { vertices, weights, target };
      } else if (command.type === 'move') {
        const target = point3(command.target);
        if (!target) throw new Error('Invalid cloth grab target.');
        if (pendingGrip) {
          if (protectEdges) {
            // Only reinforce edges already touching in the rested fit.
            // A separate pair must still be free to turn and slide.
            await settleLayers(undefined, selfGap);
            if (session.ended) return;
            protectEdges = false;
          }
          if (remember) {
            remember = false;
            try {
              await solver.rememberRest(gripSweep);
            } catch (reason) {
              console.warn('[gpufit] continuing with the ordinary grip sweep', reason);
            }
            if (session.ended) return;
          }
          released = false;
          // Keep the drape's prediction so a local drag cannot restart free fall.
          settling = relax;
          grab = surface.hold(
            solver,
            world,
            pendingGrip.vertices,
            pendingGrip.weights,
            pendingGrip.target,
          );
          pendingGrip = null;
        }
        if (!grab) throw new Error('Missing cloth grab.');
        // Use the nominal travel of a material point in one frame
        // (step.wgsl, lower bound on the contact query radius).
        const travel =
          2 * Number(solver.settings.contact) * Number(solver.settings.relaxation) * stepsPerFrame;
        following = grab.move(target, world, travel);
      } else if (command.type === 'end') {
        pendingGrip = null;
        if (grab) {
          if (relax && ordered) {
            // Local damping for one quiet window. Advance uses one
            // reference frame per command regardless of substep count.
            solver.wake();
            resistance = grab;
            remaining = Number(solver.settings.quietSteps);
          } else {
            grab.release();
            if (!relax) solver.configure(AFTER_RELEASE);
          }
          grab = null;
          released = true;
        }
      } else if (command.type !== 'settle') {
        throw new Error('The GPU fitting does not support this edit yet.');
      }
      await waitWhilePaused();
      if (session.ended) return;
      // A dynamic release can also enter the slow settling phase.
      if (released && solver.quietRun > 0) settling = true;
      if (!pendingGrip && solver.state !== 'resting') {
        // Always measure a freely moving frame before checkRest can
        // finish. A renewed motion then resets the GPU quiet counter.
        if (resistance && remaining-- <= 0) clearResistance(true);
        resistance?.damp(world);
        advance(true, settling);
        world = await solver.readWorld();
      }
      // `active` is whether the cloth is held, as the module answers; `resting` is the core's own rest.
      const follow = following?.(
        world,
        Number(solver.settings.quiet),
        Number(solver.settings.quietSteps),
      );
      const active = pendingGrip !== null || grab !== null;
      if (grab) {
        restForm = undefined;
        foldHistory = undefined;
      }
      // `resting` lets the screen settle until the cloth rests, not for a fixed few frames
      const resting = !pendingGrip && (await solver.checkRest()) === 'resting';
      if (released && resting) {
        released = false;
        reportGaps();
        logFoldRise('at rest after a tug', world);
      }
      keep(world);
      rememberButtonRest(!active && resting && restedBy() === ' by quiet');
      emit({
        type: 'dragFrame',
        requestId,
        step: ++stepNumber,
        active,
        resting,
        // A move advances one 1/60 s frame, the units of solver.quiet.
        ...(follow !== undefined ? { follow } : {}),
        positions: positions(world),
        maxSeamGapM: seamGap(world),
      });
    } catch (error) {
      clearResistance();
      emit({
        type: 'dragError',
        requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export function openGpuFit(scene: string, signal: AbortSignal | null | undefined): Response {
  const id = uuidv4();
  const session: Session = { ended: false, paused: false, commands: [] };
  sessions.set(id, session);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const abort = () => {
        end(id);
        controller.error(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      if (signal?.aborted) return abort();
      signal?.addEventListener('abort', abort, { once: true });
      const emit = (record: object | string) => {
        if (session.ended) return;
        controller.enqueue(
          encoder.encode(`${typeof record === 'string' ? record : JSON.stringify(record)}\n`),
        );
      };
      run(id, session, scene, emit)
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          emit({ type: 'error', message });
        })
        .finally(() => {
          if (session.ended) return;
          signal?.removeEventListener('abort', abort);
          end(id);
          controller.close();
        });
    },
    cancel() {
      end(id);
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Lekalo-Fitting-Session': id,
      'X-Lekalo-Fitting-Playback': '1',
    },
  });
}

/** Answers a grab or playback request of a GPU session; undefined when the session is not one. */
export function gpuFitControl(
  kind: 'grab' | 'playback',
  payload: Record<string, unknown>,
): Response | undefined {
  const id = payload.sessionId;
  if (typeof id !== 'string' || !sessions.has(id)) return undefined;
  const session = sessions.get(id)!;
  if (kind === 'playback') {
    if (typeof payload.paused !== 'boolean')
      return failure(400, 'Invalid fitting playback command.');
    session.paused = payload.paused;
    if (!session.paused) session.resume?.();
    return new Response(null, { status: 204 });
  }
  const commands = payload.commands;
  if (!Array.isArray(commands) || !commands.length || commands.length > 32)
    return failure(400, 'Invalid cloth grab commands.');
  session.commands.push(...(commands as Command[]));
  session.wakeCommands?.();
  return new Response(null, { status: 204 });
}
