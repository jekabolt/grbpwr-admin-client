import type { Affine } from 'lib/pattern-import/types';
import type { GarmentPartMap } from './part-map';
import {
  ALL_PANELS,
  type Change,
  type FitStatus,
  type GarmentEdit,
  isFullResend,
} from './protocol';
import type { GarmentPanelSnapshot, GarmentSnapshot } from './snapshot';

/**
 * Pattern edit → the input of the cloth library's live edit (section 4, rules 5 and 8):
 * `{ base, revision, changedPanels, scene }`. The layer moves the flat points of each changed
 * panel so the panel's mesh follows its new outline, keeping every vertex, triangle and seam pair;
 * the library then settles the live cloth on that scene. Nothing here touches the network or the
 * solver: the caller sends `JSON.stringify(input)` wherever the library runs.
 */

type Flat = readonly [number, number];

/** One scene vertex: the flat point (scene layout, metres) and where the cold fit started it. */
export type SolverSceneVertex = Readonly<{
  flat: Flat;
  world: readonly [number, number, number];
}>;

export type SolverScenePanel = Readonly<{
  id: string;
  vertexStart: number;
  vertexCount: number;
  [field: string]: unknown;
}>;

export type SolverSceneSeam = Readonly<{
  id: string;
  stiffnessNPerM2?: number;
  [field: string]: unknown;
}>;

export type SolverScenePanelFabric = Readonly<{ preset: string; grainDegrees: number }>;

/**
 * The scene the library holds as live. Only the fields this layer reads or writes are typed; every
 * other field is passed on as it is.
 */
export type SolverScene = Readonly<{
  vertices: readonly SolverSceneVertex[];
  panels: readonly SolverScenePanel[];
  seams: readonly SolverSceneSeam[];
  options?: Readonly<{
    panelFabrics?: Readonly<Record<string, SolverScenePanelFabric>>;
    [field: string]: unknown;
  }>;
  [field: string]: unknown;
}>;

/** A scene and the editor snapshot it was built from. */
export type FitScene = Readonly<{ scene: SolverScene; snapshot: GarmentSnapshot }>;

/**
 * The fit the library has accepted: its scene, the editor snapshot it stands for and the map, plus
 * the cold fit (or last rebuild) they came from. Mesh points are always mapped from the cold scene,
 * never from the previous edit, so a drag does not drift and putting a point back puts the mesh back.
 */
export type LiveFit = FitScene &
  Readonly<{
    map: GarmentPartMap;
    origin: FitScene;
  }>;

/** The live fit right after a cold fit or a rebuild: the scene is its own origin. */
export function coldLiveFit(
  scene: SolverScene,
  snapshot: GarmentSnapshot,
  map: GarmentPartMap,
): LiveFit {
  return { scene, snapshot, map, origin: { scene, snapshot } };
}

export type LibraryEditInput = Readonly<{
  base: number;
  revision: number;
  changedPanels: readonly string[];
  scene: SolverScene;
}>;

export type LibraryEditInputOptions = Readonly<{
  /**
   * Seam stiffness as the editor has it now, by seam key (rule 15: `seam-params` names the seam
   * only). A named seam without an entry keeps the live scene's value.
   */
  seamStiffnessNPerM2?: Readonly<Record<string, number>>;
}>;

export type LibraryEditPackage =
  | Readonly<{
      ok: true;
      input: LibraryEditInput;
      /** What becomes the live fit once the library accepts the edit; the old one stays until then. */
      next: LiveFit;
    }>
  /** The live solver cannot take this edit in place: the screen goes to `needs-rebuild`. */
  | Readonly<{ ok: false; outcome: 'needs-rebuild'; problem: string }>;

function rebuild(problem: string): LibraryEditPackage {
  return { ok: false, outcome: 'needs-rebuild', problem };
}

function place(placement: Affine, [x, y]: Flat): Flat {
  const { a, b, c, d, e, f } = placement;
  return [a * x + c * y + e, b * x + d * y + f];
}

function sameOutline(a: readonly Flat[], b: readonly Flat[]): boolean {
  return (
    a.length === b.length && a.every(([x, y], index) => x === b[index][0] && y === b[index][1])
  );
}

/** Relative size of the cross product under which a point counts as lying on an outline edge. */
const ON_EDGE = 1e-12;

/**
 * Where point `x` goes when the closed loop `from` becomes `to` (same point count): mean value
 * coordinates of `x` against `from`, applied to the displacement `to - from`. The map is exact for
 * outline points, linear along each outline edge, smooth inside, and the identity where nothing
 * moved; it is defined for points just outside the loop as well (mesh edge points sit up to a
 * fraction of a millimetre off the cut line).
 */
export function followOutline(x: Flat, from: readonly Flat[], to: readonly Flat[]): Flat {
  const n = from.length;
  const sx: number[] = new Array(n);
  const sy: number[] = new Array(n);
  const r: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    sx[i] = from[i][0] - x[0];
    sy[i] = from[i][1] - x[1];
    r[i] = Math.hypot(sx[i], sy[i]);
    if (r[i] === 0) return [to[i][0], to[i][1]];
  }
  // tan(alpha_i / 2) for the angle the edge i → i+1 subtends at x.
  const t: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cross = sx[i] * sy[j] - sx[j] * sy[i];
    const dot = sx[i] * sx[j] + sy[i] * sy[j];
    if (Math.abs(cross) <= ON_EDGE * r[i] * r[j] && dot < 0) {
      const u = r[i] / (r[i] + r[j]);
      const dx = (1 - u) * (to[i][0] - from[i][0]) + u * (to[j][0] - from[j][0]);
      const dy = (1 - u) * (to[i][1] - from[i][1]) + u * (to[j][1] - from[j][1]);
      return [x[0] + dx, x[1] + dy];
    }
    t[i] = (r[i] * r[j] - dot) / cross;
  }
  let sum = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const w = (t[(i + n - 1) % n] + t[i]) / r[i];
    sum += w;
    dx += w * (to[i][0] - from[i][0]);
    dy += w * (to[i][1] - from[i][1]);
  }
  return [x[0] + dx / sum, x[1] + dy / sum];
}

type Working = {
  outlines: Map<string, readonly Flat[]>;
  fabrics: Map<string, string>;
  seams: Set<string>;
  changed: Set<string>;
};

function collect(changes: readonly Change[], live: LiveFit, full: boolean): Working | string {
  const known = new Set(live.map.panels.map(({ panel }) => panel));
  const working: Working = {
    outlines: new Map(),
    fabrics: new Map(),
    seams: new Set(),
    changed: new Set(),
  };
  for (const change of changes) {
    switch (change.kind) {
      case 'structure':
        return `structure change: ${change.reason}`;
      case 'outline':
        if (!known.has(change.panel)) return `panel ${change.panel} is not in the part map`;
        working.outlines.set(change.panel, change.outline);
        working.changed.add(change.panel);
        break;
      case 'fabric': {
        const panels = change.panel === ALL_PANELS ? [...known] : [change.panel];
        for (const panel of panels) {
          if (!known.has(panel)) return `panel ${panel} is not in the part map`;
          working.fabrics.set(panel, change.fabric);
          working.changed.add(panel);
        }
        break;
      }
      case 'seam-params':
        working.seams.add(change.seam);
        break;
    }
  }
  if (full) for (const panel of known) working.changed.add(panel);
  return working;
}

/**
 * Builds the library input for one editor message on top of the live fit. A full resend
 * (`base === revision` at commit, rule 20) names every panel and carries every outline; the layer
 * still moves only the panels whose outline differs from the live snapshot.
 */
export function libraryEditInput(
  live: LiveFit,
  edit: GarmentEdit,
  options: LibraryEditInputOptions = {},
): LibraryEditPackage {
  const full = isFullResend(edit);
  const working = collect(edit.changes, live, full);
  if (typeof working === 'string') return rebuild(working);

  const scenePanels = new Map(live.scene.panels.map((panel) => [panel.id, panel]));
  const livePanels = new Map(live.snapshot.panels.map((panel) => [panel.id, panel]));
  const originPanels = new Map(live.origin.snapshot.panels.map((panel) => [panel.id, panel]));
  const originVertices = live.origin.scene.vertices;
  const vertices = live.scene.vertices.slice();
  const nextPanels: GarmentPanelSnapshot[] = [];

  for (const entry of live.map.panels) {
    const before = livePanels.get(entry.panel);
    if (!before) return rebuild(`panel ${entry.panel} is not in the live snapshot`);
    const outline = working.outlines.get(entry.panel);
    const fabric = working.fabrics.get(entry.panel) ?? before.fabric;
    nextPanels.push({ id: entry.panel, outline: outline ?? before.outline, fabric });
    if (!outline || sameOutline(outline, before.outline)) continue;

    const cold = originPanels.get(entry.panel);
    if (!cold) return rebuild(`panel ${entry.panel} is not in the cold snapshot`);
    if (outline.length !== cold.outline.length)
      return rebuild(
        `panel ${entry.panel}: outline has ${outline.length} points, the cold one ${cold.outline.length}`,
      );
    const panel = scenePanels.get(entry.panel);
    if (!panel) return rebuild(`panel ${entry.panel} is not in the scene`);
    const end = panel.vertexStart + panel.vertexCount;
    if (
      !Number.isSafeInteger(panel.vertexStart) ||
      panel.vertexStart < 0 ||
      end > vertices.length ||
      end > originVertices.length
    )
      return rebuild(`panel ${entry.panel}: vertex range is outside the scene`);

    if (sameOutline(outline, cold.outline)) {
      for (let index = panel.vertexStart; index < end; index++)
        vertices[index] = originVertices[index];
      continue;
    }
    const from = cold.outline.map((point) => place(entry.placement, point));
    const to = outline.map((point) => place(entry.placement, point));
    for (let index = panel.vertexStart; index < end; index++) {
      const vertex = vertices[index];
      const flat = followOutline(originVertices[index].flat, from, to);
      if (!Number.isFinite(flat[0]) || !Number.isFinite(flat[1]))
        return rebuild(`panel ${entry.panel}: a mesh point cannot follow the new outline`);
      vertices[index] = { ...vertex, flat };
    }
  }

  let sceneOptions = live.scene.options;
  if (working.fabrics.size > 0) {
    const panelFabrics: Record<string, SolverScenePanelFabric> = {
      ...live.scene.options?.panelFabrics,
    };
    for (const [panel, preset] of working.fabrics)
      panelFabrics[panel] = { grainDegrees: panelFabrics[panel]?.grainDegrees ?? 0, preset };
    sceneOptions = { ...live.scene.options, panelFabrics };
  }

  let seams = live.scene.seams;
  const stiffness = options.seamStiffnessNPerM2 ?? {};
  if (working.seams.size > 0) {
    const ids = new Set(seams.map(({ id }) => id));
    for (const key of working.seams)
      if (!ids.has(key)) return rebuild(`seam ${key} is not in the scene`);
    seams = seams.map((seam) =>
      working.seams.has(seam.id) && stiffness[seam.id] !== undefined
        ? { ...seam, stiffnessNPerM2: stiffness[seam.id] }
        : seam,
    );
  }

  const scene: SolverScene = { ...live.scene, vertices, seams, options: sceneOptions };
  if (sceneOptions === undefined) delete (scene as { options?: unknown }).options;
  const snapshot: GarmentSnapshot = { ...live.snapshot, panels: nextPanels };
  return {
    ok: true,
    input: {
      base: edit.base,
      revision: edit.revision,
      changedPanels: live.map.panels
        .map(({ panel }) => panel)
        .filter((panel) => working.changed.has(panel)),
      scene,
    },
    next: { scene, snapshot, map: live.map, origin: live.origin },
  };
}

/**
 * The live fit after the library answered `pkg`'s edit. `settled`, and `settling` at the step
 * limit, make the edited scene live (rule 6); a failure or a refusal keeps the old one. A same-mesh
 * input never comes back with a new mesh; if one does, this layer's copy of the scene is no longer
 * the library's, so it throws and the caller rebuilds.
 */
export function liveFitAfter(live: LiveFit, pkg: LibraryEditPackage, status: FitStatus): LiveFit {
  if (!pkg.ok || status.revision !== pkg.input.revision) return live;
  if (status.mesh) throw new Error('the library remeshed a same-mesh edit: rebuild the live scene');
  const accepted =
    status.state === 'settled' || (status.state === 'settling' && status.reason === 'step-limit');
  return accepted ? pkg.next : live;
}
