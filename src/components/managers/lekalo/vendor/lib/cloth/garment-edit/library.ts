import type { GarmentPartMap } from './part-map';
import {
  type FitCheck,
  type FitMesh,
  type FitPath,
  type FitReason,
  type FitStatus,
  isFitStatus,
} from './protocol';

/**
 * What the cloth library's live edit gave back (section 4, rule 8): the result of an edit it ran,
 * or the error it refused with. Refusals are messages that start with `needs-rebuild:` (rule 25)
 * or `needs-sync:` (rule 20).
 */
export type LibraryEditAnswer = Readonly<{ result: unknown }> | Readonly<{ error: unknown }>;

export type LibraryEditStatus = Readonly<{
  status: FitStatus;
  /** The library's own words for a refusal or an error: for the log, never for the screen. */
  detail?: string;
}>;

export type LibraryEditContext = Readonly<{
  garment: string;
  /** The revision of the edit the library ran. */
  revision: number;
  /** The part map of the live scene: a remesh that no longer fits it asks for a rebuild. */
  map?: GarmentPartMap;
}>;

const REBUILD_PREFIX = 'needs-rebuild:';
const SYNC_PREFIX = 'needs-sync:';
const LIBRARY_PATHS: ReadonlySet<string> = new Set<FitPath>(['same-mesh', 'remesh']);
const LIBRARY_STATES: ReadonlySet<string> = new Set(['settled', 'settling', 'failed']);

type Fields = Record<string, unknown>;

function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function count(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (record(error) && typeof error.message === 'string') return error.message;
  return String(error);
}

class LibraryResultError extends TypeError {
  constructor(problem: string) {
    super(`library result: ${problem}`);
  }
}

function measures(
  value: unknown,
  name: string,
): { seamGapMaxMm: number; edgeLengthErrorPct: number } {
  if (!record(value) || !finite(value.seamGapMaxMm) || !finite(value.edgeLengthErrorPct))
    throw new LibraryResultError(`${name} needs seamGapMaxMm and edgeLengthErrorPct`);
  return { seamGapMaxMm: value.seamGapMaxMm, edgeLengthErrorPct: value.edgeLengthErrorPct };
}

/** Only the numbers the screen reads; positions and per-seam lengths stay on the fit side. */
function checkOf(value: unknown): FitCheck {
  if (!record(value)) throw new LibraryResultError('check is missing');
  if (!finite(value.lastMotionMm)) throw new LibraryResultError('check needs lastMotionMm');
  const check: FitCheck = { ...measures(value, 'check'), lastMotionMm: value.lastMotionMm };
  if (value.easedSeams !== undefined && value.easedSeams !== null) {
    if (!Array.isArray(value.easedSeams)) throw new LibraryResultError('easedSeams must be a list');
    check.easedSeams = value.easedSeams.map((item: unknown) => {
      if (!record(item) || !text(item.seam) || !finite(item.easeMm))
        throw new LibraryResultError('an eased seam needs seam and easeMm');
      return { seam: item.seam, easeMm: item.easeMm };
    });
  }
  if (value.baseline !== undefined && value.baseline !== null)
    check.baseline = measures(value.baseline, 'baseline');
  return check;
}

function livePositionCount(value: unknown): number {
  if (!Array.isArray(value) || value.length === 0)
    throw new LibraryResultError('positionsM must be a non-empty list');
  for (const point of value) {
    if (!Array.isArray(point) || point.length !== 3 || !point.every(finite))
      throw new LibraryResultError('every position must be three finite numbers');
  }
  return value.length;
}

function triangleCountOf(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!count(value)) throw new LibraryResultError('triangleCount must be a positive integer');
  return value;
}

/**
 * The new live mesh of a remesh. The library publishes it as `mesh` (engine 2af66e172) next to its
 * own `triangleCount`; an older result without `mesh` is read from the panel's vertex counts. Both
 * must agree with the positions the result carries.
 */
function meshOf(result: Fields): FitMesh {
  if (!text(result.panel)) throw new LibraryResultError('a remesh names its panel');
  if (!count(result.newVertexCount) || !count(result.previousVertexCount))
    throw new LibraryResultError('a remesh carries the old and new vertex counts of its panel');
  const vertexCount = livePositionCount(result.positionsM);
  const triangleCount = triangleCountOf(result.triangleCount);
  const mesh: FitMesh = {
    vertexCount,
    panels: [
      {
        panel: result.panel,
        vertices: result.newVertexCount,
        previousVertices: result.previousVertexCount,
      },
    ],
  };
  if (triangleCount !== undefined) mesh.triangleCount = triangleCount;
  if (result.newVertexCount > vertexCount)
    throw new LibraryResultError('the panel has more vertices than the garment');

  const published = result.mesh;
  if (published === undefined || published === null) return mesh;
  if (!record(published)) throw new LibraryResultError('mesh must be an object');
  if (published.vertexCount !== vertexCount)
    throw new LibraryResultError(
      `mesh has ${String(published.vertexCount)} vertices, the positions ${vertexCount}`,
    );
  const publishedTriangles = triangleCountOf(published.triangleCount);
  if (
    publishedTriangles !== undefined &&
    triangleCount !== undefined &&
    publishedTriangles !== triangleCount
  )
    throw new LibraryResultError(
      `mesh has ${publishedTriangles} triangles, the result ${triangleCount}`,
    );
  if (publishedTriangles !== undefined) mesh.triangleCount = publishedTriangles;
  if (!Array.isArray(published.panels) || published.panels.length === 0)
    throw new LibraryResultError('mesh lists the panels it rebuilt');
  const panels = published.panels.map((item: unknown) => {
    if (
      !record(item) ||
      !text(item.panel) ||
      !count(item.vertices) ||
      !count(item.previousVertices)
    )
      throw new LibraryResultError('a mesh panel has a name and its new and old vertex counts');
    return { panel: item.panel, vertices: item.vertices, previousVertices: item.previousVertices };
  });
  const own = panels.find((panel) => panel.panel === result.panel);
  if (
    !own ||
    own.vertices !== result.newVertexCount ||
    own.previousVertices !== result.previousVertexCount
  )
    throw new LibraryResultError(`mesh does not match the remesh of panel ${result.panel}`);
  if (new Set(panels.map((panel) => panel.panel)).size !== panels.length)
    throw new LibraryResultError('mesh names a panel twice');
  if (panels.reduce((sum, panel) => sum + panel.vertices, 0) > vertexCount)
    throw new LibraryResultError('the panels have more vertices than the garment');
  mesh.panels = panels;
  return mesh;
}

function names(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!record(item)) return [];
    const name = item[field];
    if (text(name)) return [name];
    return Array.isArray(name) ? name.filter(text) : [];
  });
}

/**
 * Why a remesh result no longer fits the part map, or null. A remesh keeps every panel and seam
 * key and the station count on both sides of each touched seam (rule 3), so the map, its seam
 * fingerprints included, stays the editor's base; anything else needs a rebuild and a new map.
 */
export function remeshMapProblem(map: GarmentPartMap, result: unknown): string | null {
  if (!record(result)) return 'the result is not an object';
  const panels = new Set(map.panels.map((panel) => panel.panel));
  const seams = new Set(map.seams.map((seam) => seam.key));
  const namedPanels = [
    ...(text(result.panel) ? [result.panel] : []),
    ...names(result.lengths, 'panel'),
    ...names(result.seamLengths, 'panels'),
  ];
  const unknownPanel = namedPanels.find((panel) => !panels.has(panel));
  if (unknownPanel !== undefined) return `panel ${unknownPanel} is not in the part map`;
  const easedSeams = record(result.check) ? names(result.check.easedSeams, 'seam') : [];
  const namedSeams = [
    ...names(result.seamCounts, 'id'),
    ...names(result.seamLengths, 'seam'),
    ...easedSeams,
  ];
  const unknownSeam = namedSeams.find((seam) => !seams.has(seam));
  if (unknownSeam !== undefined) return `seam ${unknownSeam} is not in the part map`;
  return seamStationProblem(result);
}

/** Why the touched seams did not keep their stations, or null (rule 3). */
function seamStationProblem(result: Fields): string | null {
  if (!Array.isArray(result.seamCounts)) return 'a remesh lists the station counts of its seams';
  for (const item of result.seamCounts as unknown[]) {
    if (!record(item) || !text(item.id)) return 'every seam count names its seam';
    const counts = item.counts;
    if (!Array.isArray(counts) || counts.length !== 2 || !counts.every(count))
      return `seam ${item.id} needs a station count on each side`;
    if (counts[0] !== counts[1]) return `stations differ on the two sides of seam ${item.id}`;
  }
  return null;
}

function refusal(context: LibraryEditContext, error: unknown): LibraryEditStatus {
  const detail = errorText(error);
  const base = {
    type: 'fit-status' as const,
    garment: context.garment,
    revision: context.revision,
  };
  if (detail.startsWith(REBUILD_PREFIX))
    return { status: { ...base, state: 'needs-rebuild' }, detail };
  if (detail.startsWith(SYNC_PREFIX)) return { status: { ...base, state: 'needs-sync' }, detail };
  // Any other error left the live state and revision as they were: the same as a failed edit.
  return { status: { ...base, state: 'failed' }, detail };
}

function ranStatus(context: LibraryEditContext, result: unknown): LibraryEditStatus {
  if (!record(result)) throw new LibraryResultError('not an object');
  if (result.revision !== context.revision)
    throw new LibraryResultError(
      `answers revision ${String(result.revision)}, the edit was ${context.revision}`,
    );
  if (typeof result.path !== 'string' || !LIBRARY_PATHS.has(result.path))
    throw new LibraryResultError(`path ${String(result.path)} is not same-mesh or remesh`);
  if (typeof result.state !== 'string' || !LIBRARY_STATES.has(result.state))
    throw new LibraryResultError(
      `state ${String(result.state)} is not settled, settling or failed`,
    );
  if (!finite(result.ms) || result.ms < 0) throw new LibraryResultError('ms must be >= 0');
  const path = result.path as FitPath;
  const state = result.state as 'settled' | 'settling' | 'failed';
  const status: FitStatus = {
    type: 'fit-status',
    garment: context.garment,
    revision: context.revision,
    state,
    path,
    ms: result.ms,
  };
  if (result.reason !== null && result.reason !== undefined)
    status.reason = result.reason as FitReason;
  // A failed edit leaves the old state live (rule 6): no check, no new mesh, positions unread.
  if (
    result.mesh !== undefined &&
    result.mesh !== null &&
    (state === 'failed' || path !== 'remesh')
  )
    throw new LibraryResultError('only a remesh that went live publishes a mesh (rule 26)');
  if (state !== 'failed') {
    status.check = checkOf(result.check);
    if (path === 'remesh') {
      status.mesh = meshOf(result);
      const problem = context.map
        ? remeshMapProblem(context.map, result)
        : seamStationProblem(result);
      if (problem !== null) {
        const { type, garment, revision } = status;
        return {
          status: { type, garment, revision, state: 'needs-rebuild' },
          detail: `remesh no longer fits the part map: ${problem}`,
        };
      }
    } else livePositionCount(result.positionsM);
  }
  if (!isFitStatus(status)) throw new LibraryResultError('reason does not match state');
  return { status };
}

/**
 * The library's answer to one live edit as the status the editor reads (section 4). A remesh that
 * went live carries `mesh`, the new counts; refusals come back as `needs-rebuild` or
 * `needs-sync` with the library's words in `detail`. A malformed result throws.
 */
export function fitStatusFromLibrary(
  context: LibraryEditContext,
  answer: LibraryEditAnswer,
): LibraryEditStatus {
  if (!text(context.garment)) throw new TypeError('garment must be a non-empty string');
  if (!Number.isSafeInteger(context.revision) || context.revision < 0)
    throw new TypeError('revision must be a non-negative integer');
  if ('error' in answer) return refusal(context, answer.error);
  return ranStatus(context, answer.result);
}
