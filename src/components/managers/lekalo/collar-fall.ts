import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { initialClothFold, type ClothFold } from './cloth-fold';
import { collarNeckAndGuides } from './fashioncraft-collar-facing';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { toPieceFraction, type PatternMark } from './pattern-marks';

// Where the collar's fall line goes when the tool lays it: on the pattern's roll stitch. A collar without the
// stitch gets no line from the tool: a person draws it. How it folds is not set here: a new mark gets every fold
// line's default (`initialClothFold`, strength 1); anything else is what the owner sets.

/** The band the tool draws along the line and keeps clear of the neck seam and the edge: the tool's own picture.
 * The fit spreads the fold over the fabric's own band (gpu-fit/fold-terms `foldBandWidth`), not this. */
export const COLLAR_FALL_ZONE_MM = 30;
/** The line sticks to the roll stitch within this. */
export const COLLAR_FALL_SNAP_MM = 5;
/** Room between the fold band and the neck seam or the collar's edge. */
const CLEARANCE_MM = 3;
const STEP_MM = 10;

export type CollarFallGeometry = NonNullable<ReturnType<typeof collarNeckAndGuides>> & {
  /** How far the neck seam lies inside the cut neck: `neck` is the cut, every offset here is from the seam. */
  neckAllowanceMm: number;
};

export function collarFallGeometry(fixture: ShirtFixture): CollarFallGeometry | undefined {
  const geometry = collarNeckAndGuides(fixture);
  if (!geometry) return;
  // the sewing line: the piece's own contour, else the one its allowance was read with
  const sewing =
    fixture.tableProjection.pieces
      .find(({ pieceId }) => pieceId === geometry.pieceId)
      ?.contours.find(({ role, closed }) => role === 'sewing-boundary' && closed)
      ?.vertices.map(({ pointMm }) => pointMm) ??
    fixture.pieceFeatures.get(geometry.featureKey)?.seamAllowance?.sewing;
  const widths = sewing
    ? geometry.neck.map((p) => distanceToPolyline(p, sewing, true)).sort((a, b) => a - b)
    : [];
  const neckAllowanceMm = widths.length
    ? Math.round(10 * widths[Math.floor(widths.length / 2)]!) / 10
    : 0;
  return { ...geometry, neckAllowanceMm };
}

/** A saved mark's offset from the neck seam: marks written before the tool counted from the seam
 * (no `offsetFrom`) hold it from the cut, and are read on the same line. */
export function collarFallMarkOffset(geometry: CollarFallGeometry, mark: PatternMark) {
  if (mark.offsetMm === undefined) return;
  return mark.offsetFrom === 'seam' ? mark.offsetMm : mark.offsetMm - geometry.neckAllowanceMm;
}

/** The roll stitch of the pattern as one line from one collar end to the other, if the collar has one:
 * its halves ordered along the neck seam and joined where they meet. */
export function collarRollStitchPath(geometry: CollarFallGeometry): ShirtPoint[] | undefined {
  const { neck } = geometry;
  const arcs = [0];
  for (let i = 1; i < neck.length; i++)
    arcs.push(arcs[i - 1]! + Math.hypot(neck[i]!.x - neck[i - 1]!.x, neck[i]!.y - neck[i - 1]!.y));
  // how far along the neck seam a point sits (its nearest neck point)
  const along = (p: ShirtPoint) => {
    let best = Infinity,
      at = 0;
    for (let i = 0; i + 1 < neck.length; i++) {
      const a = neck[i]!,
        b = neck[i + 1]!;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        length = dx * dx + dy * dy;
      const t = length
        ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
        : 0;
      const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
      if (d < best) [best, at] = [d, arcs[i]! + (arcs[i + 1]! - arcs[i]!) * t];
    }
    return at;
  };
  const halves = geometry.guides
    .filter((half) => half.length > 1)
    .map((half) => (along(half[0]!) > along(half.at(-1)!) ? [...half].reverse() : [...half]))
    .sort((a, b) => along(a[0]!) - along(b[0]!));
  if (!halves.length) return;
  const path: ShirtPoint[] = [];
  for (const p of halves.flat())
    if (!path.length || Math.hypot(p.x - path.at(-1)!.x, p.y - path.at(-1)!.y) > 0.5) path.push(p);
  return path.length > 1 ? path : undefined;
}

/** The fold line `offsetMm` from the neck seam. On a collar with a roll stitch it is that stitch, moved by
 * the difference between `offsetMm` and the stitch's own distance (none at the default), so the tool and
 * the pattern show one line; without a stitch it is the neck seam moved `offsetMm` into the collar. */
export function collarFallPath(geometry: CollarFallGeometry, offsetMm: number): ShirtPoint[] {
  const stitch = collarRollStitchPath(geometry);
  const stitchMm = collarRollStitchMm(geometry);
  if (stitch && stitchMm !== undefined)
    return toTheEdges(geometry, movedStitch(geometry, stitch, offsetMm - stitchMm));
  return neckOffsetPath(geometry, offsetMm + geometry.neckAllowanceMm);
}

/** The line carried on straight from both ends to the collar's edge, as the fold runs out through the ends
 * (the pattern marks the stitch short of them). */
function toTheEdges(geometry: CollarFallGeometry, path: ShirtPoint[]): ShirtPoint[] {
  if (path.length < 2) return path;
  const out = (end: ShirtPoint, from: ShirtPoint) => {
    const length = Math.hypot(end.x - from.x, end.y - from.y) || 1;
    const step = { x: (end.x - from.x) / length, y: (end.y - from.y) / length };
    let last: ShirtPoint | undefined;
    for (let mm = 1; ; mm++) {
      const p = { x: end.x + step.x * mm, y: end.y + step.y * mm };
      if (!pointInRing(p, geometry.outline)) return last;
      last = p;
    }
  };
  const head = out(path[0]!, path[1]!),
    tail = out(path.at(-1)!, path.at(-2)!);
  return [...(head ? [head] : []), ...path, ...(tail ? [tail] : [])];
}

/** The stitch moved `by` millimetres away from the neck seam, each point along the line's own normal. */
function movedStitch(geometry: CollarFallGeometry, stitch: ShirtPoint[], by: number): ShirtPoint[] {
  if (Math.abs(by) < 1e-6) return stitch;
  const { winding, outline } = geometry;
  const normal = (a: ShirtPoint, b: ShirtPoint) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (-winding * (b.y - a.y)) / length, y: (winding * (b.x - a.x)) / length };
  };
  return stitch
    .map((p, i) => {
      const before = i ? normal(stitch[i - 1]!, p) : undefined;
      const after = i + 1 < stitch.length ? normal(p, stitch[i + 1]!) : undefined;
      const n = { x: (before?.x ?? 0) + (after?.x ?? 0), y: (before?.y ?? 0) + (after?.y ?? 0) };
      const length = Math.hypot(n.x, n.y) || 1;
      return { x: p.x + (n.x / length) * by, y: p.y + (n.y / length) * by };
    })
    .filter((p) => pointInRing(p, outline));
}

/** The cut neck moved `offsetMm` into the collar, kept where it lies inside the cut. */
function neckOffsetPath(geometry: CollarFallGeometry, offsetMm: number): ShirtPoint[] {
  const { neck, winding, outline } = geometry;
  const path: ShirtPoint[] = [];
  for (let i = 0; i + 1 < neck.length; i++) {
    const a = neck[i]!,
      b = neck[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) continue;
    const count = Math.max(1, Math.ceil(length / STEP_MM));
    for (let k = i ? 1 : 0; k <= count; k++) {
      const t = k / count;
      // the same inward normal the neckline tacks take
      const p = {
        x: a.x + (b.x - a.x) * t - (winding * offsetMm * (b.y - a.y)) / length,
        y: a.y + (b.y - a.y) * t + (winding * offsetMm * (b.x - a.x)) / length,
      };
      if (
        pointInRing(p, outline) &&
        distanceToPolyline(p, neck, false) > offsetMm - 0.5 &&
        !path.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < STEP_MM / 2)
      )
        path.push(p);
    }
  }
  return path;
}

/** How far the roll stitch runs from the neck seam, if the collar has one: the fold may lie on it. */
export function collarRollStitchMm(geometry: CollarFallGeometry) {
  const points = geometry.guides.flat();
  if (!points.length) return;
  const sum = points.reduce((total, p) => total + distanceToPolyline(p, geometry.neck, false), 0);
  return Math.round(sum / points.length - geometry.neckAllowanceMm);
}

/** The default offset (the roll stitch, none without it), and a dragged one stuck to the stitch when near it. */
export function collarFallOffset(geometry: CollarFallGeometry): number | undefined;
export function collarFallOffset(geometry: CollarFallGeometry, offsetMm: number): number;
export function collarFallOffset(geometry: CollarFallGeometry, offsetMm?: number) {
  const stitch = collarRollStitchMm(geometry);
  if (offsetMm === undefined) return stitch;
  return stitch !== undefined && Math.abs(offsetMm - stitch) < COLLAR_FALL_SNAP_MM
    ? stitch
    : offsetMm;
}

/** Offsets whose band stays clear of the neck seam and the collar's edge (the roll stitch it may lie on). */
export function collarFallRange(geometry: CollarFallGeometry, zoneMm = COLLAR_FALL_ZONE_MM) {
  const start = collarFallOffset(geometry);
  if (start === undefined) return;
  const half = zoneMm / 2 + CLEARANCE_MM;
  const clear = (offset: number) => {
    const path = collarFallPath(geometry, offset);
    if (path.length < 4) return false;
    const neckFree = geometry.neck.slice(0, -1);
    // The band runs out through the collar's two ends; along its middle it must not meet the outer seam.
    const middle = path.slice(Math.floor(path.length / 4), Math.ceil((path.length * 3) / 4));
    return (
      path.every((p) => distanceToPolyline(p, neckFree, false) >= half) &&
      middle.every((p) => distanceToPolyline(p, geometry.outline, true) >= half)
    );
  };
  // Clear offsets make one window between the neck seam and the edge; keep the one nearest the default.
  const windows: { min: number; max: number }[] = [];
  for (let offset = 1; offset <= 200; offset++) {
    if (!clear(offset)) continue;
    const last = windows.at(-1);
    if (last && last.max === offset - 1) last.max = offset;
    else windows.push({ min: offset, max: offset });
  }
  const gap = ({ min, max }: { min: number; max: number }) => Math.max(0, min - start, start - max);
  return windows.sort((a, b) => gap(a) - gap(b))[0];
}

export const collarFallFold = (geometry: CollarFallGeometry): ClothFold => ({
  ...initialClothFold,
  side: geometry.winding,
  toward: 'outside',
  beforeSewing: true,
});

export const isCollarFall = (mark: PatternMark) =>
  Boolean(mark.clothFold?.beforeSewing && !mark.clothFold.preFold);

/** The mark the tool writes: a pattern line on the upper collar, the fold set on it. */
export function collarFallMark(
  fixture: ShirtFixture,
  geometry: CollarFallGeometry,
  offsetMm: number,
  id: string,
  /** The fold the mark carries now: moving the line keeps its angle and strength. */
  previous?: ClothFold,
): PatternMark | undefined {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === geometry.pieceId);
  const fold = collarFallFold(geometry);
  const path = collarFallPath(geometry, offsetMm);
  if (!piece || path.length < 2) return;
  return {
    id,
    pieceId: geometry.pieceId,
    mode: 'line',
    points: path.map((point) => toPieceFraction(piece, point)),
    text: 'collar fall',
    offsetMm,
    offsetFrom: 'seam',
    clothFold: previous
      ? {
          ...fold,
          angle: previous.angle,
          ...(previous.pressWeight ? { pressWeight: previous.pressWeight } : {}),
        }
      : fold,
  };
}
