import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  boundaryReferenceOptions,
  boundaryReferencePath,
  type PointLineReference,
} from './point-line-binding';
import { shirtConstructionFeatures } from './sewing';
import { canReferencePatternLine, markPath } from './pattern-marks';
import { parallelPatternPath } from './precision-pattern-geometry';
import { sub, add } from './internal-geometry';
import type { Item } from './internal-model';

export type Rail = {
  points: readonly Point[];
  label: string;
  reference?: PointLineReference;
  insideSign?: number;
  loop?: boolean;
  id?: string;
};
export type Snap = { at: Point; label: string; guide?: readonly Point[]; distance: number };
type Spot = { at: Point; label: string; id?: string };

export function snapScene(
  f: ShirtFixture,
  id: string,
  items: Item[],
  cut: readonly Point[],
  stitch?: readonly Point[],
) {
  const rails: Rail[] = [],
    spots: Spot[] = [];
  const features = shirtConstructionFeatures(f, id);
  for (const { reference } of boundaryReferenceOptions(f, id)) {
    const path = boundaryReferencePath(f, id, reference);
    if (path)
      rails.push({
        ...path,
        reference,
        label: reference.role === 'sewing-boundary' ? 'Stitch line' : 'Cut edge',
      });
  }
  for (const [ring, label] of [
    [cut, 'Cut edge'],
    [stitch, 'Stitch line'],
  ] as const) {
    if (!ring?.length) continue;
    if (!rails.some((r) => r.label === label)) rails.push({ points: ring, loop: true, label });
    for (const n of features?.notches ?? [])
      spots.push({
        at: closestOnPolyline(label === 'Stitch line' ? n.seamSourceAt ?? n.at : n.at, ring, true)
          .q,
        label: 'Notch',
      });
  }
  if (features?.fold) rails.push({ points: [features.fold.a, features.fold.b], label: 'Fold' });
  for (const { mark, lock } of items) {
    const points = markPath(f, mark);
    if (points.length === 1) spots.push({ at: points[0]!, label: 'Mark', id: mark.id });
    if (points.length < 2) continue;
    const reference: PointLineReference | undefined =
      !lock && canReferencePatternLine(mark) ? { kind: 'mark', markId: mark.id } : undefined;
    rails.push({
      id: mark.id,
      points,
      reference,
      label: mark.guideline ? 'Guide' : 'Internal line',
    });
  }
  for (const rail of rails) {
    const path = pathOf(rail.points, false);
    if (!path) continue;
    const { points, id } = rail;
    for (const at of [points[0]!, points.at(-1)!])
      spots.push({ at, label: id ? 'End point' : 'Corner', id });
    spots.push({ at: pointAt(path, path.total / 2), label: 'Midpoint', id });
    if (id)
      for (let i = 1; i < points.length - 1; i++) {
        const a = sub(points[i]!, points[i - 1]!),
          b = sub(points[i + 1]!, points[i]!);
        if (a.x * b.x + a.y * b.y < 0.9 * Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y))
          spots.push({ at: points[i]!, label: 'Corner', id });
      }
  }
  return { spots, rails };
}
export type SnapScene = ReturnType<typeof snapScene>;
export function nearestRail(rails: Rail[], q: Point, radius: number) {
  let best: Rail | undefined;
  for (const r of rails) {
    const d = dist(q, closestOnPolyline(q, r.points, !!r.loop).q);
    if (d < radius) {
      best = r;
      radius = d;
    }
  }
  return best;
}
// Snap in display units. A corner wins over a nearby projection, but the
// closest seam stays reachable even where a cut edge runs parallel to it.
export function snapAt(
  scene: SnapScene,
  q: Point,
  radius: number,
  origin?: Point,
  omit = new Set<string>(),
): Snap | undefined {
  let best: Snap | undefined;
  let score = radius * 1.22;
  const offer = (at: Point, label: string, weight: number, guide?: readonly Point[]) => {
    const distance = dist(q, at);
    const cost = distance * weight + (weight > 0.9 ? radius * 0.28 : 0);
    if (distance > radius || cost >= score || (origin && dist(origin, at) < 1e-6)) return;
    if (best && (label === 'Vertical' || label === 'Horizontal') && best.distance < radius * 0.35)
      return;
    score = cost;
    best = { at, label, distance, guide };
  };
  for (const s of scene.spots) if (!s.id || !omit.has(s.id)) offer(s.at, s.label, 0.52);
  const axis =
    origin && dist(q, origin) > radius * 1.35
      ? Math.abs(q.x - origin.x) < radius * 0.55
        ? 'Vertical'
        : Math.abs(q.y - origin.y) < radius * 0.55
          ? 'Horizontal'
          : undefined
      : undefined;
  const near: { a: Point; b: Point }[] = [];
  for (const r of scene.rails) {
    if (r.id && omit.has(r.id)) continue;
    const { q: p, seg } = closestOnPolyline(q, r.points, !!r.loop);
    if (dist(p, q) > radius) continue;
    const a = r.points[seg]!,
      b = r.points[(seg + 1) % r.points.length]!;
    if (a && b && near.length < 24) {
      const v = sub(b, a);
      for (const line of near) {
        const w = sub(line.b, line.a);
        const det = v.x * w.y - v.y * w.x;
        if (Math.abs(det) < 1e-8) continue;
        const d = sub(line.a, a);
        const t = (d.x * w.y - d.y * w.x) / det,
          s = (d.x * v.y - d.y * v.x) / det;
        if (t > 0 && t < 1 && s > 0 && s < 1)
          offer({ x: a.x + t * v.x, y: a.y + t * v.y }, 'Intersection', 0.45);
      }
      near.push({ a, b });
    }
    if (origin && axis) {
      const key = axis === 'Vertical' ? 'x' : 'y';
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1]!,
          b = r.points[i]!;
        const t = (origin[key] - a[key]) / (b[key] - a[key]);
        if (t >= 0 && t <= 1) {
          const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          offer(at, r.label + ' · ' + axis, 0.43, [origin, at]);
        }
      }
    }
    offer(p, r.label, 0.93, r.points);
  }
  if (origin && axis) {
    const at = axis === 'Vertical' ? { x: origin.x, y: q.y } : { x: q.x, y: origin.y };
    offer(at, axis, 1.3, [origin, at]);
  }
  return best;
}

// Align a new corner with earlier knots, including the opposite corner
// of a pocket. A real hit on a pattern line always takes precedence.
export function alignKnots(
  knots: readonly Point[],
  q: Point,
  radius: number,
  hit?: Snap,
): Snap | undefined {
  if (knots.length < 2 || (hit && hit.label !== 'Vertical' && hit.label !== 'Horizontal'))
    return hit;
  const at = { ...(hit?.at ?? q) };
  let x = hit?.label === 'Vertical' ? knots.at(-1) : undefined;
  let y = hit?.label === 'Horizontal' ? knots.at(-1) : undefined;
  for (const key of ['x', 'y'] as const) {
    if (key === 'x' ? x : y) continue;
    let limit = radius * 0.52;
    for (const a of knots.slice(0, -1)) {
      const d = Math.abs(a[key] - q[key]);
      if (d >= limit || dist(a, q) < radius) continue;
      at[key] = a[key];
      limit = d;
      if (key === 'x') x = a;
      else y = a;
    }
  }
  if (!(x || y) || dist(at, knots.at(-1)!) < 1e-6) return hit;
  return {
    at,
    distance: dist(q, at),
    label: x && y ? 'Aligned' : x ? 'Vertical' : 'Horizontal',
    guide: [...(x ? [x] : []), at, ...(y ? [y] : [])],
  };
}

export function snapMove(
  scene: SnapScene,
  anchors: Point[],
  delta: Point,
  radius: number,
  omit: Set<string>,
) {
  let best: Snap | undefined,
    shift = delta;
  for (const anchor of anchors) {
    const q = add(anchor, delta);
    const candidate = snapAt(scene, q, radius, anchor, omit);
    if (candidate && (!best || candidate.distance < best.distance)) {
      const corrected = sub(candidate.at, anchor);
      if (Math.hypot(corrected.x, corrected.y) < 0.001) continue;
      best = candidate;
      shift = corrected;
    }
  }
  return { snap: best, delta: shift };
}

export function insetPath(rail: Rail, mm: number, otherSide = false) {
  const side = (rail.insideSign ?? 1) * (otherSide ? -1 : 1);
  return parallelPatternPath(rail.points, mm, side > 0 ? 'left' : 'right');
}

export function draggedOffset(rail: Rail, at: Point, snap: boolean) {
  const { q, seg, d } = closestOnPolyline(at, rail.points, false);
  const a = rail.points[seg]!,
    b = rail.points[seg + 1]!;
  const side = (b.x - a.x) * (at.y - q.y) - (b.y - a.y) * (at.x - q.x);
  const rounded = Math.round(d * 10) / 10;
  const preset = snap
    ? [5, 7, 10, 15, 20, 25, 30, 40, 50].find((v) => Math.abs(v - d) < 0.8)
    : undefined;
  const mm = preset ?? Math.max(0.1, rounded);
  return { rail, mm, other: side * (rail.insideSign ?? 1) < 0, base: q };
}
