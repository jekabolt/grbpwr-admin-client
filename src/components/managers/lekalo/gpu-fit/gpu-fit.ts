// The GPU step (wt/cloth-gpu, as the picture lane runs it) as a local fitting runner inside the page.
// It answers the same fit / grab / playback requests as the other runners and writes the same
// records (start, frame, done, dragFrame), so the screen draws it with its own code:
// - the module (in a worker) checks the scene and writes its `start` record, then packs the scene;
// - the package goes through prepareShirt (the picture lane's preparation), the body is the baked
//   distance field of the scene's own mannequin, baked on the GPU for every fit (any measurements);
// - the step runs on the GPU until the cloth rests; positions are read back for every frame sent.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  carryFitPositions,
  fitPackageMeshCheck,
} from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/fit-package';
import type { SolverScene } from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/library-input';
import { openSeams } from './open-seams';
import { piercedChords } from './pierced-chords';
import { foldStart, type FoldHistory } from './fold-resume';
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
  settledContacts,
  crossingSides,
  sewingContacts,
  contactOrder,
  contactPositions,
  orderedContacts,
  snapshotRange,
} from './pre-fold-contacts';
import { closureClearance, sewingPath, stagedStitches, type SewingTack } from './pre-fold-sewing';
import { preFoldGrips, holdPreFolds, releasePreFolds } from './pre-fold-hold';
import {
  crossedEdges,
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
import { fittingOptions, fittingSearch, guardedFittingGrid } from './fitting-search';
import { denseFittingMesh } from '../fitting-mesh';
import { fastSettling, freeFoldTips } from './fast-settling';
import { AFTER_RELEASE, ClothSolver } from './vendor/cloth-gpu/src/solver.js';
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
) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const {
    originalGripAreaM2,
    originalGripPeak: _legacyPeak,
    ...parsed
  } = JSON.parse(scene) as {
    originalGripAreaM2?: readonly number[];
    originalGripPeak?: readonly number[];
    vertices: unknown[];
    body?: { vertices?: number[][]; triangles?: number[][] };
    seams?: { operation?: number; pairs: [number, number][] }[];
    panels: { id: string; sourcePieceId?: string; vertexStart: number; vertexCount: number }[];
    options?: { panelFabrics?: Record<string, { preset?: string }> };
    layerLevels?: Record<string, number>;
    closures?: readonly SewingTack[];
    facingTacks?: readonly SewingTack[];
    layerTacks?: readonly SewingTack[];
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
  const { start, files } = await preparedOf(
    foldLines.length ||
      parsed.fabric ||
      parsed.layerLevels ||
      parsed.ironPresses ||
      parsed.pieceHolds
      ? JSON.stringify({
          ...parsed,
          foldLines: undefined,
          fabric: undefined,
          layerLevels: undefined,
          ironPresses: undefined,
          pieceHolds: undefined,
        })
      : scene,
  );
  if (session.ended) return;
  console.info(
    `[gpufit] scene checked and packed in ${(performance.now() - preparedAt).toFixed(0)} ms`,
  );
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
  const sceneNow = parsed as unknown as SolverScene;
  let warm: string | undefined;
  // the page's first Play after a reload starts from the rest kept with the fitting
  let restored = false;
  if (savedSeed) {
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
    ? preFoldGrips(pack, parsed.panels, foldLines, SELF_GAP + thicknessMm! / 1000)
    : [];
  if (grips.length) {
    pack = holdPreFolds(pack, grips, layerPressure);
    console.info(`[gpufit] pre-fold: holding ${grips.length} pairs until seam closure`);
  }
  const preBent = foldLines.some((line) => line.preFold && line.angle > 0);
  const selfGap = pack.layerPairs?.length || preBent ? SELF_GAP : 0;
  const tacks = [...(parsed.facingTacks ?? []), ...(parsed.layerTacks ?? [])];
  const ordered = preBent || ((fastenings.length > 0 || tacks.length > 0) && selfGap > 0);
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

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter.');
  const device = await adapter.requestDevice({
    requiredFeatures: [...adapter.features] as GPUFeatureName[],
    requiredLimits: {
      maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage),
    },
  });
  session.device = device;
  device.addEventListener('uncapturederror', (event) =>
    console.error(`[gpufit] ${(event as GPUUncapturedErrorEvent).error.message}`),
  );
  if (session.ended) return device.destroy();
  // The body is the current mannequin's distance field, baked here on the solver's own device.
  const fieldKey = await bodyFieldKey(body.vertices, body.triangles);
  let field = fields.get(fieldKey);
  if (field) console.info('[gpufit] same mannequin as a recent Play, its body field reused');
  else {
    field = await bakeBodyField(device, body.vertices.flat(), body.triangles.flat());
    if (session.ended) return;
    fields.set(fieldKey, field);
    while (fields.size > FIELDS_KEPT) fields.delete(fields.keys().next().value!);
    console.info(`[gpufit] body field baked in ${field.timing.totalMs.toFixed(0)} ms`);
  }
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
  // Local time/quality experiment. Ordinary Play and saved fits keep the
  // reference path. Both experiments require a real, measured drape mass.
  const query = new URLSearchParams(window.location.search);
  const speed = fittingOptions(query);
  const measured = files['drape-masses.bin'];
  const trial =
    speed.enabled &&
    !!measured &&
    staged &&
    ordered &&
    dense &&
    !restored &&
    !parsed.pieceHolds &&
    !parsed.ironPresses?.length;
  const resumed = trial ? foldStart(foldHistory, lastFit, sceneNow, check) : undefined;
  foldHistory = undefined;
  const restGroups = resumed?.groups.slice() ?? [];
  const earlySweeps = trial && speed.earlySweeps && !resumed;
  const localSearch = trial && speed.local;
  const seams = (parsed.seams ?? []).flatMap(({ pairs }) => pairs);
  // step.wgsl caps the adaptive search radius at four times contact.
  // Limit it to the layer gap while already folded plies are sliding.
  // With relaxation below half, opposite moves cannot span that gap.
  const sewingContact = ordered ? Math.min(CONTACT, selfGap / 4) : CONTACT;
  if (ordered) {
    if (resumed) {
      // Rebuild every rest term from the edited pattern, in the same order
      // as the cold solve. Only the live positions go on the device later.
      releasePreFolds(pack.terms, preFoldStart, selfGap);
      for (const group of restGroups) pack = supportCrossings(pack, group, layerPressure, SELF_GAP);
      pack.masses.set(new Float32Array(measured!));
      warm = 'small contour edit with settled folds';
    }
    pack.order = contactOrder(pack.order, pack.n);
    pack.colorRanges = [snapshotRange(pack.n), ...pack.colorRanges];
  }
  const shaders = ordered
    ? {
        ...SHADERS,
        vbd: contactPositions(staged && overlaps.length ? travelingContactShader(vbd) : vbd),
        selfcontact: orderedContacts(
          staged
            ? sewingContacts(selfcontact, parsed.panels, stacked, preFoldStart + grips.length)
            : selfcontact,
        ),
      }
    : SHADERS;
  for (const group of restGroups) {
    if (group.every((edge) => 'side' in edge))
      shaders.selfcontact = crossingSides(shaders.selfcontact, group, seams);
  }
  if (localSearch) shaders.selfcontact = guardedFittingGrid(shaders.selfcontact);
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
      ...(contactWidths.length
        ? {
            selfExclude: Math.min(...contactWidths),
            ...(staged || !parsed.seams?.some((s) => s.pairs.length) ? { selfStart: 'now' } : {}),
          }
        : {}),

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

  console.info(`[gpufit] ${n} cloth vertices on the GPU, ${pack.termCount} terms`);
  if (warm) console.info(`[gpufit] warm start from the last fit: ${warm}`);
  emit(start);
  const t0 = performance.now();
  let sent = -1;
  if (resumed) {
    const live = (pack.positions as Float32Array).slice();
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) live[4 * i + k] = resumed.fit.world[3 * i + k]! - pack.origin[k];
    device.queue.writeBuffer(solver.positionBuffer, 0, live);
  }
  let world = await solver.readWorld();
  // `gpuframes` caps the fit for checks on a slow (software) adapter.
  const limit = Number(query.get('gpuframes')) || FRAME_LIMIT;
  // Minimum movement ball of the contact integrator (step.wgsl).
  // The sewn state uses the original terms, including after a mouse grab.
  let held: ReturnType<typeof temporaryPlacement> | undefined;
  let waiting = parsed.pieceHolds;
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
            ? []
            : delayed
              ? [
                  ...(parsed.facingTacks ?? []),
                  ...(parsed.layerTacks ?? []).filter((t) => t.afterOperation === undefined),
                ]
              : tacks,
        )
      : undefined;
  const carry =
    staged &&
    sewing &&
    travelOverSeams(pack, supportStart, overlaps, SELF_GAP + thicknessMm! / 1000);
  const gravity = solver.settings.gravity as number[];
  const sliding = solver.settings.selfFriction;
  if (staged && !resumed) solver.configure({ selfFriction: 0 });
  // Once the target reaches zero the edges can still be apart. Match
  // watchSeams' physical test on the last readback before removing support.
  const closedEnough = () => {
    if (!staged || !seams.length) return true;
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
      ...(staged ? { selfFriction: sliding, selfGrid: 1 } : {}),
      ...search?.settled,
      ...(ordered ? { contact: selfGap / 2 } : {}),
    });
    console.info(
      `[gpufit] ${stalled ? 'supports released' : 'seams closed'}, cloth-on-cloth and the stretch limit on at frame ${frame}, ${(performance.now() - t0).toFixed(0)} ms`,
    );
  };
  // Only bind material points after sewing and free settling. The two
  // regions can be far apart (or facing another layer) in the initial layout.
  let pressed = pack,
    nextShader = shaders.selfcontact;
  const supported = new Set<string>();
  for (const group of restGroups) for (const edge of group) supported.add(edge.key);
  const settleLayers = async (presses?: readonly LayerPress[], reach = 0) => {
    const local = localPositions();
    const held = (presses ?? []).flatMap((press, index) => {
      try {
        const pairs = ironContacts({ ...pack, positions: local }, parsed.panels, press, (panel) =>
          panelThicknessMm(panel, parsed.options, thicknessMm),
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
      pressed = supportCrossings(pressed, edges, layerPressure, SELF_GAP);
      if (trial) restGroups.push(edges);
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
      { grabs: surface.capacity, settings: { ...solver.settings, selfStart: 'now' } },
    );
    if (session.ended) return false;
    if (uncap.length) {
      uncapFoldHinges(pressed.terms, uncap);
      device.queue.writeBuffer(next.terms, 0, pressed.terms);
    }
    device.queue.writeBuffer(next.positionBuffer, 0, local);
    if (reach || presses) next.inheritContactSides(solver);
    solver.dispose();
    solver = next;
    tips?.bind(solver);
    relax = true;
    return true;
  };
  let drapeMasses = measured && !resumed ? new Float32Array(measured) : undefined;
  let pending = parsed.ironPresses;
  const checkCrossings = ordered && fastenings.length > 0;
  const spent = { gpu: 0, read: 0, emit: 0, encode: 0, pause: 0, rest: 0 };
  const spentLine = (frames: number) =>
    `per frame: wall ${((performance.now() - t0) / frames).toFixed(1)} ms, gpu wait ${(spent.gpu / frames).toFixed(1)}, read back ${(spent.read / frames).toFixed(1)}, to screen ${(spent.emit / frames).toFixed(1)}, encode ${(spent.encode / frames).toFixed(1)}, pause check ${(spent.pause / frames).toFixed(1)}, rest check ${(spent.rest / frames).toFixed(1)}`;
  for (let frame = 1; frame <= limit && !session.ended; frame++) {
    let tick = performance.now();
    await waitWhilePaused();
    spent.pause += performance.now() - tick;
    if (session.ended) return;
    tick = performance.now();
    if (sewing && frame <= sewing.frames) {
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
    emit({
      type: 'frame',
      step: frame,
      phase: 'drape',
      positions: positions(world),
      maxSeamGapM: seamGap(world),
    });
    spent.emit += performance.now() - mark;
    mark = performance.now();
    if ((sewing && frame < sewing.frames) || delayed?.moving) continue;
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
    // The first slow step marks the transition from free fall to
    // settling. Pinning a panel during free fall swings everything
    // attached to it. Measure a fresh quiet window under the new load.
    if (
      waiting &&
      delayed?.pending === undefined &&
      frame < limit &&
      (selfOnAt || !selfGap) &&
      solver.quietRun > 0
    ) {
      holdPieces(frame);
      if (held) continue;
    }
    if (rest === 'resting') {
      // If the seams cannot close against provisional supports, a quiet
      // or exhausted held solve is not an assembled garment. Remove the
      // supports and let the normal contact solve use its own rest test.
      if (staged && !selfOnAt && solver.selfActive) {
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
  tips?.verify(solver);
  if (delayed?.pending !== undefined)
    throw Error('Incomplete layer stitching after operation ' + delayed.pending);
  // the core's own restedBy compares the quiet run with quietSteps unscaled; here in steps of this dt
  const restedBy = () => {
    if (solver.state !== 'resting') return '';
    const { quietSteps, dt } = solver.settings;
    return solver.quietRun >= Number(quietSteps) / (60 * Number(dt)) ? ' by quiet' : ' by limit';
  };
  // A quiet panel can be caught on the body while one seam is still open.
  // Report the same stations after a tug as at the end of assembly.
  const reportGaps = (force = false) => {
    const gap = Number(solver.settings.selfSeamGap);
    if (!force && seamGap(world) < gap) return;
    const report = openSeams(world, parsed.seams ?? [], gap, Number(solver.settings.selfSeamShare));
    if (force || report.rows.length) console.warn('[gpufit] open seams ' + JSON.stringify(report));
  };
  reportGaps(restedBy() !== ' by quiet' || (!selfOnAt && grips.length > 0));
  if (waiting || (!selfOnAt && grips.length)) {
    const detail = waiting ? 'piece hold incomplete' : 'check open seams';
    window.dispatchEvent(new CustomEvent('cloth-iron-warning', { detail }));
  }
  console.info(
    `[gpufit] done at frame ${sent}, ${(performance.now() - t0).toFixed(0)} ms, seam gap ${(seamGap(world) * 1000).toFixed(2)} mm, ${solver.state}${restedBy()}, ${spentLine(sent)}`,
  );
  logFoldRise('fitted', world);
  for (const pleat of scenePleats(parsed.foldLines ?? [])) {
    const m = pleatMeasure(world, pack, parsed.panels, parsed.seams ?? [], pleat);
    console.info(
      `[gpufit] pleat on ${pleat.panel} at rest: seam ${m.seam} gap ${m.seamMm} mm; ${m.through} of ${m.edges} edges near the creases through the cloth, ${m.squeezed} squeezed under 90%; ${m.turn}`,
    );
  }
  keep(world);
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
    const current = {
      fit: lastFit!,
      groups: restGroups,
      edgeContact: !!solver.settings.edgeContact,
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
          steps: sent,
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
    step: sent,
    elapsedMs: performance.now() - t0,
    maxSeamGapM: seamGap(world),
  });

  // Live cloth: one answer per command, as the module's interactive loop does.
  let stepNumber = sent;
  let grab: ReturnType<typeof surface.hold> | null = null;
  let released = false;
  let settling = false;
  let protectEdges = checkCrossings && relax;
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
        grab?.release();
        if (protectEdges) {
          // Only reinforce edges already touching in the rested fit.
          // A separate pair must still be free to turn and slide.
          await settleLayers(undefined, selfGap);
          if (session.ended) return;
          protectEdges = false;
        }
        released = false;
        // A relaxed equilibrium is stationary only with the same prediction
        // used to find it. Don't restart free fall across the entire garment
        // just because one material point is now held.
        settling = relax;
        grab = surface.hold(solver, world, vertices, weights, target);
      } else if (command.type === 'move') {
        const target = point3(command.target);
        if (!target) throw new Error('Invalid cloth grab target.');
        // Use the nominal travel of a material point in one frame
        // (step.wgsl, lower bound on the contact query radius).
        const travel =
          2 * Number(solver.settings.contact) * Number(solver.settings.relaxation) * stepsPerFrame;
        following = grab?.move(target, world, travel);
      } else if (command.type === 'end') {
        grab?.release();
        // Keep the drape's damping for stationary solves. A dynamic
        // release still needs the longer slide under its own weight.
        if (!relax) solver.configure(AFTER_RELEASE);
        grab = null;
        released = true;
      } else if (command.type !== 'settle') {
        throw new Error('The GPU fitting does not support this edit yet.');
      }
      await waitWhilePaused();
      if (session.ended) return;
      // A dynamic release can also enter the slow settling phase.
      if (released && solver.quietRun > 0) settling = true;
      if (solver.state !== 'resting') advance(true, settling);
      world = await solver.readWorld();
      // `active` is whether the cloth is held, as the module answers; `resting` is the core's own rest.
      const follow = following?.(
        world,
        Number(solver.settings.quiet),
        Number(solver.settings.quietSteps),
      );
      const active = grab !== null;
      // a tugged cloth is not the rest the form holds
      if (active) {
        restForm = undefined;
        foldHistory = undefined;
      }
      // `resting` lets the screen settle until the cloth rests, not for a fixed few frames
      const resting = (await solver.checkRest()) === 'resting';
      if (released && resting) {
        released = false;
        reportGaps();
        logFoldRise('at rest after a tug', world);
      }
      keep(world);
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
      emit({
        type: 'dragError',
        requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export function openGpuFit(scene: string, signal: AbortSignal | null | undefined): Response {
  const id = crypto.randomUUID();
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
