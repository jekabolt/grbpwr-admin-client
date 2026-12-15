import type {
  SolverScene,
  SolverScenePanel,
} from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/library-input';
import {
  fitPackageMeshCheck,
  type FitPackageMeshCheck,
} from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/fit-package';

type Crossing = { outerVertex: number; lowerTriangle: readonly number[] };
type Fit = { scene: SolverScene; world: Float32Array; body: string };
export type FoldResume<T extends Crossing> = {
  fit: Fit;
  groups: T[][];
  edgeContact: boolean;
  // Only the accepted cold pose owns a load. An edit never becomes its own prior.
  restGradient?: Float32Array;
};
export type FoldHistory<T extends Crossing> = {
  reference: FoldResume<T>;
  current: FoldResume<T>;
};

const contains = (p: SolverScenePanel, i: number) =>
  i >= p.vertexStart && i < p.vertexStart + p.vertexCount;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
// Rebuilding the contour can move unrelated points by a few floating-point ulps.
const ROUND_OFF_M = 1e-12;
const MAX_EDIT_M = 0.0011;

// Only an explicit release of a normally closed fastening has a closed
// stage. An initially open design or a global unbutton command does not.
export function beforeRelease<T extends { id: string }>(
  buttons: readonly { id: string; initiallyOpen?: boolean }[],
  joints: readonly T[],
  active: readonly T[],
  exceptions: readonly string[] | undefined,
): readonly T[] | undefined {
  if (!exceptions || exceptions.length !== 1 || !active.length) return;
  const id = exceptions[0];
  const button = buttons.find((item) => item.id === id);
  if (!button || button.initiallyOpen || active.some((joint) => joint.id === id)) return;
  const ids = new Set(active.map((joint) => joint.id));
  const before = joints.filter((joint) => joint.id === id || ids.has(joint.id));
  if (
    before.length !== active.length + 1 ||
    new Set(before.map((j) => j.id)).size !== before.length ||
    !same(
      before.filter((j) => j.id !== id),
      active,
    )
  )
    return;
  return before;
}

// A button click removes a constraint on cloth already at rest. Reuse
// that pose only when exactly one identifiable closure disappeared. Every
// other input, including the layout, mesh, seam pairs and material, must
// be identical. A repeated Play or a re-fastening starts a fresh solve.
export function openedFastening<T extends FoldResume<Crossing>>(
  accepted: T | undefined,
  latest: Fit | undefined,
  next: SolverScene,
  body: string,
): T | undefined {
  if (
    !accepted ||
    accepted.fit !== latest ||
    latest.body !== body ||
    latest.world.length !== 3 * next.vertices.length ||
    !latest.world.every(Number.isFinite)
  )
    return;
  const from = latest.scene;
  const id = (entry: unknown) =>
    entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string'
      ? entry.id
      : '';
  const before = from.closures,
    after = next.closures;
  if (!Array.isArray(before) || !Array.isArray(after) || after.length + 1 !== before.length) return;
  const ids = before.map(id);
  if (ids.includes('') || new Set(ids).size !== ids.length) return;
  const remaining = new Set(after.map(id));
  if (
    remaining.size !== after.length ||
    !same(
      before.filter((c) => remaining.has(id(c))),
      after,
    )
  )
    return;
  for (const key of new Set([...Object.keys(from), ...Object.keys(next)]))
    if (key !== 'closures' && !same(from[key], next[key])) return;
  return accepted;
}

function smallMetricsChange(a: unknown, b: unknown) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key !== 'lengthsM' && key !== 'weightsM') return false;
    const old = (a as Record<string, unknown>)[key];
    const next = (b as Record<string, unknown>)[key];
    if (!Array.isArray(old) || !Array.isArray(next) || old.length !== next.length) return false;
    if (
      !old.every(
        (x, i) =>
          Number.isFinite(x) &&
          Number.isFinite(next[i]) &&
          x >= 0 &&
          next[i] >= 0 &&
          Math.abs(x - next[i]) <= 2 * MAX_EDIT_M,
      )
    )
      return false;
  }
  return true;
}

/**
 * Check every edit against both the live cloth and the last cold fit. Taking
 * the latest result as the next starting point accumulates settling motion,
 * even on an Undo/Redo pair with byte-identical inputs. A large cumulative
 * edit starts a new cold fit. Only two rests are retained, never a chain.
 */
export function foldStart<T extends Crossing>(
  history: FoldHistory<T> | undefined,
  latest: Fit | undefined,
  next: SolverScene,
  check: FitPackageMeshCheck | undefined,
): FoldResume<T> | undefined {
  if (!history || !canResumeFolds(history.current, latest, next, check)) return;
  const { reference, current } = history;
  const load = reference.restGradient;
  if (load && (load.length !== 4 * next.vertices.length || !load.every(Number.isFinite))) return;
  if (current === reference) return reference;
  if (reference.fit.body !== current.fit.body) return;
  const from = reference.fit.scene;
  const referenceCheck = fitPackageMeshCheck(from, next);
  if (!referenceCheck.sameMesh) return;
  if (!referenceCheck.changedVertices.length) {
    // The live cut really changed (checked above). Undo back to the exact
    // reference goes through a fresh quiet window and contact checks too.
    return same(from, next) ? reference : undefined;
  }
  return canResumeFolds(reference, reference.fit, next, referenceCheck) ? reference : undefined;
}

/**
 * Only transfer an equilibrated mesh after a small edit away from every folded panel
 * and active crossing. The caller rebuilds the material terms and verifies all
 * contacts on the new shape. An unchanged layout remains an explicit cold start.
 */
export function canResumeFolds<T extends Crossing>(
  accepted: FoldResume<T> | undefined,
  latest: Fit | undefined,
  next: SolverScene,
  check: FitPackageMeshCheck | undefined,
): accepted is FoldResume<T> {
  if (!accepted || !latest || !check?.sameMesh || !check.changedVertices.length) return false;
  const { fit, groups } = accepted;
  const previous = fit.scene;
  // A drag replaces the stored pose. Only the exact pose associated with the
  // saved contact order can safely bring those contacts into another fit.
  if (
    latest.scene !== previous ||
    latest.body !== fit.body ||
    fit.world.length !== 3 * next.vertices.length ||
    latest.world.length !== fit.world.length ||
    !fit.world.every((v, i) => Number.isFinite(v) && latest.world[i] === v)
  )
    return false;
  let panel: SolverScenePanel | undefined;
  for (const i of check.changedVertices) {
    const a = previous.vertices[i]!.flat,
      b = next.vertices[i]!.flat;
    const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (distance <= ROUND_OFF_M) continue;
    if (!(distance <= MAX_EDIT_M)) return false;
    panel ??= next.panels.find((p) => contains(p, i));
    if (!panel || !contains(panel, i)) return false;
  }
  if (!panel) return false;
  const edited = panel;
  const folds = next.foldLines as
    | readonly { preFold?: boolean; panels: readonly string[] }[]
    | undefined;
  if (!folds?.some((f) => f.preFold) || folds.some((f) => f.panels.includes(edited.id)))
    return false;
  if (next.pieceHolds || (next.ironPresses as readonly unknown[] | undefined)?.length) return false;
  for (const group of groups)
    for (const crossing of group) {
      if (
        contains(panel, crossing.outerVertex) ||
        crossing.lowerTriangle.some((i) => contains(edited, i))
      )
        return false;
    }
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (key === 'vertices' || key === 'seams' || key === 'meshAudit') continue;
    if (!same(previous[key], next[key])) return false;
  }
  // The dense builder recalculates lengths and station weights at a moved
  // boundary. All other seam properties, including the pair order, must match.
  for (const [i, seam] of previous.seams.entries()) {
    const { chainMetrics: before, ...old } = seam;
    const { chainMetrics: after, ...fresh } = next.seams[i]!;
    if (!same(old, fresh)) return false;
    if (same(before, after)) continue;
    const pairs = seam.pairs as readonly (readonly number[])[];
    if (
      !pairs?.some((pair) => pair.some((j) => contains(edited, j))) ||
      !smallMetricsChange(before, after)
    )
      return false;
  }
  for (let i = 0; i < next.vertices.length; i++) {
    const a = previous.vertices[i]!,
      b = next.vertices[i]!;
    const movement = Math.hypot(...a.world.map((v, k) => v - b.world[k]!));
    if (!(movement <= (contains(panel, i) ? 0.002 : ROUND_OFF_M))) return false;
  }
  return true;
}
