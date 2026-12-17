/**
 * Pattern editor → fit: "a panel changed". Section 4 of the cloth solver interface notes,
 * version 3. Every message is a plain object so it survives `postMessage` unchanged.
 *
 * An outline is in metres in the editor piece's own coordinates (y up), counter-clockwise, a
 * closed loop whose first point is not repeated at the end. The fit side places it in the scene
 * layout with the part map (rule 9). Every change carries a whole value (rule 13).
 */

export const GARMENT_EDIT_PROTOCOL_VERSION = 3 as const;

/** The fabric change that applies to every panel of the garment. */
export const ALL_PANELS = '*' as const;

export type FlatPoint = [number, number];

export type GarmentEditPhase = 'preview' | 'commit';

export type StructureReason = 'seam' | 'panel' | 'dart' | 'closure';

export type Change =
  | { kind: 'outline'; panel: string; outline: FlatPoint[] }
  | { kind: 'fabric'; panel: string; fabric: string }
  /** Weight or stiffness of one seam; the same vertices stay sewn, so nothing is reset. */
  | { kind: 'seam-params'; seam: string }
  /** Anything the live solver cannot swap in place, re-stitching a seam included: a rebuild. */
  | { kind: 'structure'; reason: StructureReason };

export type GarmentEdit = {
  type: 'garment-edit';
  /** Internal garment key, size included (`garmentKey`); never shown on screen. */
  garment: string;
  /** Grows by one with every edit message of the garment. */
  revision: number;
  /** The revision this edit was made on top of. `base === revision` marks a full resend. */
  base: number;
  /** `preview` while the pointer is still down, `commit` once it is released. */
  phase: GarmentEditPhase;
  changes: Change[];
};

export type FitState =
  | 'queued'
  | 'remeshing'
  | 'settling'
  | 'settled'
  | 'needs-rebuild'
  | 'needs-sync'
  | 'failed';

export type FitPath = 'same-mesh' | 'remesh' | 'rebuild';

/** Why a fast path stopped short of `settled`: the step limit, or an unhealthy state. */
export type FitReason = 'step-limit' | 'diverged' | 'non-finite' | 'seam-gap-grew';

/** `step-limit` comes only with `settling`: the state is healthy, accepted and still settling. */
export const HEALTHY_STOP_REASON = 'step-limit' as const;

export type FitMeasures = {
  seamGapMaxMm: number;
  /** The largest over seams without ease, measured along each seam on both sides. */
  edgeLengthErrorPct: number;
};

export type FitCheck = FitMeasures & {
  /** The largest vertex move over the last step. */
  lastMotionMm: number;
  /** Seams whose sides differ in length by design; left out of `edgeLengthErrorPct`. */
  easedSeams?: { seam: string; easeMm: number }[];
  /**
   * The same measures at the cold fit or the last rebuild, never lowered by accepted edits
   * (rules 21–22): judge by the change, not by the absolute number.
   */
  baseline?: FitMeasures;
};

/** One panel whose mesh the remesh path replaced. */
export type FitMeshPanel = {
  panel: string;
  vertices: number;
  previousVertices: number;
};

/**
 * The live mesh changed (path `remesh`): the picture reloads its buffers at these counts instead of
 * writing new positions into the old ones. Seam station counts are kept, so the part map and the
 * editor's seam fingerprints stay as they are.
 */
export type FitMesh = {
  /** Vertices of the whole garment in the new live mesh. */
  vertexCount: number;
  /** Triangles of the whole garment, when the library reports them (rule 28). */
  triangleCount?: number;
  panels: FitMeshPanel[];
};

export type FitStatus = {
  type: 'fit-status';
  garment: string;
  /** The edit revision this status answers. */
  revision: number;
  state: FitState;
  path?: FitPath;
  ms?: number;
  /** `step-limit` with `settling`; `diverged`, `non-finite` or `seam-gap-grew` with `failed`. */
  reason?: FitReason;
  /** Arrives with `settled` and with `settling` at the step limit. */
  check?: FitCheck;
  /**
   * Only with path `remesh` once the new mesh is live: `settled`, or `settling` at the step limit
   * (rule 26). A failed remesh leaves the old mesh live (rule 6), so it carries none.
   */
  mesh?: FitMesh;
};

/**
 * What the screen shows: the edit sat, is still settling, or the garment needs a full resend or a
 * rebuild. A failed fast path leaves the live state and revision as they were, and the screen
 * offers a rebuild, so it reads as `needs-rebuild`.
 */
export type FitScreenState = 'settled' | 'settling' | 'needs-sync' | 'needs-rebuild';

const FIT_STATES: ReadonlySet<string> = new Set<FitState>([
  'queued',
  'remeshing',
  'settling',
  'settled',
  'needs-rebuild',
  'needs-sync',
  'failed',
]);
const FIT_PATHS: ReadonlySet<string> = new Set<FitPath>(['same-mesh', 'remesh', 'rebuild']);
const UNHEALTHY_REASONS: ReadonlySet<string> = new Set<FitReason>([
  'diverged',
  'non-finite',
  'seam-gap-grew',
]);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function measures(value: unknown): value is Record<string, unknown> & FitMeasures {
  return record(value) && finite(value.seamGapMaxMm) && finite(value.edgeLengthErrorPct);
}

function fitCheck(value: unknown): value is FitCheck {
  if (!measures(value) || !finite(value.lastMotionMm)) return false;
  if (value.baseline !== undefined && !measures(value.baseline)) return false;
  const eased = value.easedSeams;
  if (eased === undefined) return true;
  return (
    Array.isArray(eased) &&
    eased.every(
      (item: unknown) =>
        record(item) && typeof item.seam === 'string' && item.seam !== '' && finite(item.easeMm),
    )
  );
}

function count(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function fitMesh(value: unknown): value is FitMesh {
  if (!record(value) || !count(value.vertexCount)) return false;
  if (value.triangleCount !== undefined && !count(value.triangleCount)) return false;
  const panels = value.panels;
  if (!Array.isArray(panels) || panels.length === 0) return false;
  const total = value.vertexCount;
  const seen = new Set<string>();
  return panels.every((item: unknown) => {
    if (!record(item) || typeof item.panel !== 'string' || item.panel === '') return false;
    if (seen.has(item.panel)) return false;
    seen.add(item.panel);
    return count(item.vertices) && count(item.previousVertices) && item.vertices <= total;
  });
}

/**
 * Statuses cross a worker boundary, so their shape is checked before anything reads them. A
 * reason must match its state (rule 6): the step limit only while settling, an unhealthy state
 * only with `failed`. A new mesh comes only with an accepted remesh.
 */
export function isFitStatus(value: unknown): value is FitStatus {
  if (!record(value)) return false;
  if (value.type !== 'fit-status') return false;
  if (typeof value.garment !== 'string' || value.garment === '') return false;
  if (!Number.isSafeInteger(value.revision) || (value.revision as number) < 0) return false;
  if (typeof value.state !== 'string' || !FIT_STATES.has(value.state)) return false;
  if (value.path !== undefined && (typeof value.path !== 'string' || !FIT_PATHS.has(value.path)))
    return false;
  if (value.ms !== undefined && (!finite(value.ms) || value.ms < 0)) return false;
  if (value.reason !== undefined) {
    if (value.reason === HEALTHY_STOP_REASON) {
      if (value.state !== 'settling') return false;
    } else if (typeof value.reason !== 'string' || !UNHEALTHY_REASONS.has(value.reason)) {
      return false;
    } else if (value.state !== 'failed') return false;
  }
  if (value.check !== undefined && !fitCheck(value.check)) return false;
  if (value.mesh !== undefined) {
    if (value.path !== 'remesh') return false;
    const live =
      value.state === 'settled' ||
      (value.state === 'settling' && value.reason === HEALTHY_STOP_REASON);
    if (!live) return false;
    if (!fitMesh(value.mesh)) return false;
  }
  return true;
}

/**
 * The new mesh a status brings, or null: the picture reloads its buffers when this is not null.
 */
export function fitMeshChange(status: Pick<FitStatus, 'mesh'>): FitMesh | null {
  return status.mesh ?? null;
}

export function fitScreenState(status: Pick<FitStatus, 'state'>): FitScreenState {
  switch (status.state) {
    case 'settled':
      return 'settled';
    case 'needs-sync':
      return 'needs-sync';
    case 'needs-rebuild':
    case 'failed':
      return 'needs-rebuild';
    case 'queued':
    case 'remeshing':
    case 'settling':
      return 'settling';
  }
}

/**
 * The garment key of one size (rule 12): an edit of another size is another garment, with its own
 * revisions.
 */
export function garmentKey(garment: string, size: string): string {
  if (typeof garment !== 'string' || garment === '')
    throw new TypeError('garment must be a non-empty string');
  if (typeof size !== 'string' || size === '')
    throw new TypeError('size must be a non-empty string');
  return `${garment}@${size}`;
}

/**
 * A full resend carries the whole garment and does not depend on any earlier revision (rule 14):
 * `base === revision` at the commit phase.
 */
export function isFullResend(edit: Pick<GarmentEdit, 'revision' | 'base' | 'phase'>): boolean {
  return edit.base === edit.revision && edit.phase === 'commit';
}
