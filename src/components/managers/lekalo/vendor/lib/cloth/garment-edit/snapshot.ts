import {
  ALL_PANELS,
  isFullResend,
  type Change,
  type FlatPoint,
  type GarmentEdit,
  type StructureReason,
} from './protocol';

/**
 * What the fit side needs to know about a garment, taken from the pattern editor at one moment.
 * Panels use the scene's panel ids; an outline is the contour the scene meshes, in metres in the
 * editor piece's own coordinates (section 4 v3, rule 9).
 * Darts and closures are opaque keys: a key changes exactly when what the item joins changes,
 * never because a point on its edge moved.
 */
export type GarmentPanelSnapshot = Readonly<{
  id: string;
  outline: readonly (readonly [number, number])[];
  /** The solver's fabric preset (see `sceneSolverFabric`). */
  fabric: string;
}>;

/**
 * A seam, told apart by two fingerprints, because the live solver pays very differently for them:
 * `stitch` covers which points are sewn to which (sides, anchors, stitch pairs), and a change
 * re-pairs vertices and rebuilds contact candidates; `tuning` covers how the seam pulls (weight,
 * stiffness, pressing), and a change keeps every stitch and the candidate list. A missing
 * fingerprint compares equal only to a missing one.
 *
 * Fingerprints come from the part map of the cold fit or the last rebuild and stay as they are
 * after a remesh (rule 27): the remesh keeps the stations of every seam, so what is sewn to what has not
 * changed, though the live scene's vertex pairs (and so their hash) have. Recomputing them would
 * read as a re-stitch and turn the next edit into a rebuild. A remesh that does not keep the
 * stations comes back as `needs-rebuild`, and the rebuild brings a new map.
 */
export type GarmentSeamSnapshot = Readonly<{ key: string; stitch?: string; tuning?: string }>;

export type GarmentSnapshot = Readonly<{
  panels: readonly GarmentPanelSnapshot[];
  seams: readonly GarmentSeamSnapshot[];
  darts: readonly string[];
  closures: readonly string[];
}>;

/** How the seams of two snapshots differ. A seam both re-stitched and re-tuned is `restitched`. */
export type SeamChanges = {
  added: string[];
  removed: string[];
  /** Same seam, other points sewn together: the solver re-pairs vertices and rebuilds contacts. */
  restitched: string[];
  /** Same stitches, other weight or stiffness: the cheap case, sent as `seam-params`. */
  retuned: string[];
};

/** One micron. Editor coordinates are millimetres with six decimals, far below this. */
export const DEFAULT_OUTLINE_TOLERANCE_M = 1e-6;

const STRUCTURE_ORDER: readonly StructureReason[] = ['panel', 'seam', 'dart', 'closure'];

/** Returns the first problem with a snapshot, or null when it can be diffed and sent. */
export function garmentSnapshotProblem(snapshot: GarmentSnapshot): string | null {
  const ids = new Set<string>();
  for (const panel of snapshot.panels) {
    if (typeof panel.id !== 'string' || panel.id === '' || panel.id === ALL_PANELS)
      return 'panel id must be a non-empty string other than "*"';
    if (ids.has(panel.id)) return `panel ${panel.id} appears twice`;
    ids.add(panel.id);
    if (typeof panel.fabric !== 'string' || panel.fabric === '')
      return `panel ${panel.id} has no fabric`;
    if (panel.outline.length < 3) return `panel ${panel.id} outline has fewer than 3 points`;
    for (const point of panel.outline)
      if (point.length !== 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))
        return `panel ${panel.id} outline has a non-finite point`;
    const first = panel.outline[0];
    const last = panel.outline[panel.outline.length - 1];
    if (first[0] === last[0] && first[1] === last[1])
      return `panel ${panel.id} outline repeats its first point at the end`;
  }
  const seamKeys = new Set<string>();
  for (const seam of snapshot.seams) {
    if (typeof seam.key !== 'string' || seam.key === '')
      return 'seam key must be a non-empty string';
    if (seamKeys.has(seam.key)) return `seam ${seam.key} appears twice`;
    seamKeys.add(seam.key);
    for (const value of [seam.stitch, seam.tuning])
      if (value !== undefined && typeof value !== 'string')
        return `seam ${seam.key} fingerprints must be strings`;
  }
  for (const [name, keys] of [
    ['dart', snapshot.darts],
    ['closure', snapshot.closures],
  ] as const)
    for (const key of keys)
      if (typeof key !== 'string' || key === '') return `${name} key must be a non-empty string`;
  return null;
}

/** Seam by seam: added, removed, re-stitched, re-tuned. Listing order does not count. */
export function classifySeamChanges(prev: GarmentSnapshot, next: GarmentSnapshot): SeamChanges {
  const before = new Map(prev.seams.map((seam) => [seam.key, seam]));
  const after = new Set(next.seams.map(({ key }) => key));
  const changes: SeamChanges = { added: [], removed: [], restitched: [], retuned: [] };
  for (const seam of next.seams) {
    const old = before.get(seam.key);
    if (!old) changes.added.push(seam.key);
    else if (old.stitch !== seam.stitch) changes.restitched.push(seam.key);
    else if (old.tuning !== seam.tuning) changes.retuned.push(seam.key);
  }
  for (const seam of prev.seams) if (!after.has(seam.key)) changes.removed.push(seam.key);
  return changes;
}

function seamsRebuilt(prev: GarmentSnapshot, next: GarmentSnapshot): boolean {
  const { added, removed, restitched } = classifySeamChanges(prev, next);
  return added.length + removed.length + restitched.length > 0;
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((key, index) => key === right[index]);
}

function sameOutline(
  a: GarmentPanelSnapshot['outline'],
  b: GarmentPanelSnapshot['outline'],
  tolerance: number,
): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (Math.abs(a[index][0] - b[index][0]) > tolerance) return false;
    if (Math.abs(a[index][1] - b[index][1]) > tolerance) return false;
  }
  return true;
}

function copyOutline(outline: GarmentPanelSnapshot['outline']): FlatPoint[] {
  return outline.map(([x, y]) => [x, y]);
}

/** Structure reasons that differ between two snapshots, in a fixed order. */
export function structureReasons(prev: GarmentSnapshot, next: GarmentSnapshot): StructureReason[] {
  const differs: Record<StructureReason, boolean> = {
    panel: !sameKeys(
      prev.panels.map(({ id }) => id),
      next.panels.map(({ id }) => id),
    ),
    // A re-tune is not structure: it goes as `seam-params` (section 4 v2).
    seam: seamsRebuilt(prev, next),
    dart: !sameKeys(prev.darts, next.darts),
    closure: !sameKeys(prev.closures, next.closures),
  };
  return STRUCTURE_ORDER.filter((reason) => differs[reason]);
}

/**
 * The changes that turn `prev` into `next`. A change of panels, darts, closures or of which seams
 * sew which points means a rebuild, so then only `structure` changes are returned. Otherwise: one
 * `outline` per panel whose contour moved, then fabric changes (when several panels change and the
 * garment ends up in one fabric, a single `*` change says so), then one `seam-params` per re-tuned
 * seam.
 */
export function diffGarmentSnapshots(
  prev: GarmentSnapshot,
  next: GarmentSnapshot,
  tolerance = DEFAULT_OUTLINE_TOLERANCE_M,
): Change[] {
  const reasons = structureReasons(prev, next);
  if (reasons.length > 0) return reasons.map((reason) => ({ kind: 'structure', reason }));

  const before = new Map(prev.panels.map((panel) => [panel.id, panel]));
  const changes: Change[] = [];
  const fabricChanged: GarmentPanelSnapshot[] = [];
  for (const panel of next.panels) {
    const old = before.get(panel.id);
    if (!old) continue;
    if (!sameOutline(old.outline, panel.outline, tolerance))
      changes.push({ kind: 'outline', panel: panel.id, outline: copyOutline(panel.outline) });
    if (old.fabric !== panel.fabric) fabricChanged.push(panel);
  }
  const fabrics = new Set(next.panels.map(({ fabric }) => fabric));
  if (fabricChanged.length > 1 && fabrics.size === 1)
    changes.push({ kind: 'fabric', panel: ALL_PANELS, fabric: fabricChanged[0].fabric });
  else
    for (const panel of fabricChanged)
      changes.push({ kind: 'fabric', panel: panel.id, fabric: panel.fabric });
  for (const seam of classifySeamChanges(prev, next).retuned)
    changes.push({ kind: 'seam-params', seam });
  return changes;
}

/** What a sent message set: outlines and fabrics by panel, params by seam. */
export type ChangedKeys = Readonly<{
  outlines: ReadonlySet<string>;
  fabrics: ReadonlySet<string>;
  seams: ReadonlySet<string>;
}>;

export const NO_CHANGED_KEYS: ChangedKeys = {
  outlines: new Set(),
  fabrics: new Set(),
  seams: new Set(),
};

/** The keys `changes` set on `snapshot`; a `*` fabric sets every panel's. */
export function changedKeys(changes: readonly Change[], snapshot: GarmentSnapshot): ChangedKeys {
  const outlines = new Set<string>();
  const fabrics = new Set<string>();
  const seams = new Set<string>();
  for (const change of changes) {
    if (change.kind === 'outline') outlines.add(change.panel);
    else if (change.kind === 'seam-params') seams.add(change.seam);
    else if (change.kind === 'fabric')
      for (const id of change.panel === ALL_PANELS
        ? snapshot.panels.map((panel) => panel.id)
        : [change.panel])
        fabrics.add(id);
  }
  return { outlines, fabrics, seams };
}

export function unionChangedKeys(a: ChangedKeys, b: ChangedKeys): ChangedKeys {
  return {
    outlines: new Set([...a.outlines, ...b.outlines]),
    fabrics: new Set([...a.fabrics, ...b.fabrics]),
    seams: new Set([...a.seams, ...b.seams]),
  };
}

/**
 * The changes that bring the fit side to `next` from `base`, whichever of the messages that set
 * `touched` it applied or skipped: everything that differs from `base`, plus every touched key at
 * its value in `next`. With nothing touched this is `diffGarmentSnapshots`.
 */
export function changesSince(
  base: GarmentSnapshot,
  next: GarmentSnapshot,
  touched: ChangedKeys,
  tolerance = DEFAULT_OUTLINE_TOLERANCE_M,
): Change[] {
  const changes = diffGarmentSnapshots(base, next, tolerance);
  if (touched.outlines.size + touched.fabrics.size + touched.seams.size === 0) return changes;
  if (changes.some((change) => change.kind === 'structure')) return changes;

  const own = changedKeys(changes, next);
  const outlines = new Set([...own.outlines, ...touched.outlines]);
  const fabrics = new Set([...own.fabrics, ...touched.fabrics]);
  const seams = new Set([...own.seams, ...touched.seams]);
  const allFabric = changes.find(
    (change) => change.kind === 'fabric' && change.panel === ALL_PANELS,
  );
  return [
    ...next.panels
      .filter((panel) => outlines.has(panel.id))
      .map(
        (panel): Change => ({
          kind: 'outline',
          panel: panel.id,
          outline: copyOutline(panel.outline),
        }),
      ),
    ...(allFabric
      ? [allFabric]
      : next.panels
          .filter((panel) => fabrics.has(panel.id))
          .map((panel): Change => ({ kind: 'fabric', panel: panel.id, fabric: panel.fabric }))),
    ...next.seams
      .filter((seam) => seams.has(seam.key))
      .map((seam): Change => ({ kind: 'seam-params', seam: seam.key })),
  ];
}

/**
 * The whole garment as changes: every panel's outline, then every panel's fabric, then every
 * seam's params, so a re-tune the fit side lost comes back too.
 */
export function fullResendChanges(snapshot: GarmentSnapshot): Change[] {
  return [
    ...snapshot.panels.map(
      (panel): Change => ({
        kind: 'outline',
        panel: panel.id,
        outline: copyOutline(panel.outline),
      }),
    ),
    ...snapshot.panels.map(
      (panel): Change => ({ kind: 'fabric', panel: panel.id, fabric: panel.fabric }),
    ),
    ...snapshot.seams.map((seam): Change => ({ kind: 'seam-params', seam: seam.key })),
  ];
}

function mergeChanges(older: readonly Change[], newer: readonly Change[]): Change[] {
  const reasons = new Set<StructureReason>();
  for (const change of [...older, ...newer])
    if (change.kind === 'structure') reasons.add(change.reason);
  if (reasons.size > 0)
    return STRUCTURE_ORDER.filter((reason) => reasons.has(reason)).map((reason) => ({
      kind: 'structure',
      reason,
    }));

  const outlines = new Map<string, Change>();
  const seams = new Set<string>();
  let fabrics: Change[] = [];
  for (const change of [...older, ...newer]) {
    if (change.kind === 'outline') outlines.set(change.panel, change);
    else if (change.kind === 'fabric')
      fabrics =
        change.panel === ALL_PANELS
          ? [change]
          : [
              ...fabrics.filter((kept) => kept.kind === 'fabric' && kept.panel !== change.panel),
              change,
            ];
    else if (change.kind === 'seam-params') seams.add(change.seam);
  }
  return [
    ...outlines.values(),
    ...fabrics,
    ...[...seams].map((seam): Change => ({ kind: 'seam-params', seam })),
  ];
}

/**
 * For the fit side: fold a waiting preview into the edit that displaces it, so dropping the
 * preview (rule 1) does not break the base chain (rule 2). Changes carry absolute values, so the
 * merge is exact. Returns null when the two cannot be folded: another garment, a broken chain, or
 * an older commit, which is never skipped and must be applied on its own.
 */
export function mergeGarmentEdits(older: GarmentEdit, newer: GarmentEdit): GarmentEdit | null {
  if (older.garment !== newer.garment) return null;
  if (isFullResend(newer)) return newer;
  if (older.phase === 'commit' || newer.base !== older.revision) return null;
  return {
    type: 'garment-edit',
    garment: newer.garment,
    revision: newer.revision,
    base: older.base,
    phase: newer.phase,
    changes: mergeChanges(older.changes, newer.changes),
  };
}
