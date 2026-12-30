import { dist, pathOf, pointAt, pointInRing, project, type Path } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { walkAlignment } from '../walk-pattern-geometry';

type Point = ShirtPoint;
const minus = (p: Point, q: Point) => ({ x: p.x - q.x, y: p.y - q.y });
const cross = (p: Point, q: Point) => p.x * q.y - p.y * q.x;
const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y;
const along = (p: Point, d: Point, s: number) => ({ x: p.x + d.x * s, y: p.y + d.y * s });
function unit(d: Point) {
  const size = Math.hypot(d.x, d.y);
  if (size > 1e-6 && Number.isFinite(size)) return { x: d.x / size, y: d.y / size };
}
// Intersect the actual cutting outline, including a shaped hem if present.
// A tangent grazed at a vertex is not necessarily an exit from the cloth.
function exitCut(ring: Path, at: Point, direction: Point) {
  if (project(ring, at).d < 1e-6) return { at, point: at, length: 0 };
  if (!pointInRing(at, ring.pts)) return;
  let length = Infinity;
  for (let i = 0; i < ring.pts.length; i++) {
    const p = ring.pts[i];
    const edge = minus(ring.pts[(i + 1) % ring.pts.length], p);
    const det = cross(direction, edge);
    if (Math.abs(det) < 1e-9) continue;
    const diff = minus(p, at);
    const distance = cross(diff, edge) / det;
    const fraction = cross(diff, direction) / det;
    if (fraction < -1e-8 || fraction > 1 + 1e-8 || distance < 0 || distance >= length) continue;
    if (!pointInRing(along(at, direction, distance + 1e-5), ring.pts)) length = distance;
  }
  if (!Number.isFinite(length)) return;
  return { at, point: along(at, direction, length), length };
}

export type EndInput = {
  sewing?: readonly Point[];
  cut: readonly Point[];
  seam: readonly Point[];
};
// Work from the actual corner that terminates the stitching. A stop in
// the middle of a segment has no adjacent corner to compare.
export function readEnd({ sewing, cut, seam }: EndInput) {
  if (!sewing || seam.length < 2) return;
  const ring = pathOf(sewing, true),
    shell = pathOf(cut, true),
    run = pathOf(seam, false);
  if (!ring || !shell || !run || run.total < 1e-5) return;
  const origin = run.pts[0];
  const indices = ring.pts.flatMap((p, i) => (dist(p, origin) < 1e-5 ? [i] : []));
  if (indices.length !== 1) return;
  const i = indices[0],
    n = ring.pts.length;
  const entry = unit(minus(run.pts[1], origin));
  if (!entry) return;
  const before = unit(minus(ring.pts[(i + n - 1) % n], origin));
  const after = unit(minus(ring.pts[(i + 1) % n], origin));
  if (!before || !after) return;
  const forward = dot(entry, after) > 0.99999;
  if (forward === dot(entry, before) > 0.99999) return;
  const into = forward ? after : before;
  const adjacent = forward ? before : after;
  const end = exitCut(shell, origin, { x: -into.x, y: -into.y });
  if (!end) return;
  const direction = forward ? 1 : -1;
  let width;
  // Measure perpendicular to the seam 10 mm inside the end. Do not mix
  // widths from different stations when a short segment ends sooner.
  if (run.total > 10.01) {
    const sample = pointAt(run, 10);
    const s = ring.cum[i] + direction * 10;
    if (dist(pointAt(ring, s), sample) < 1e-5) {
      const t = unit(minus(pointAt(run, 10.01), pointAt(run, 9.99)));
      if (t) width = exitCut(shell, sample, { x: direction * t.y, y: -direction * t.x });
    }
  }
  return { origin, into, adjacent, direction, end, width };
}

export function compareEnds(fixed: EndInput, moving: EndInput) {
  const a = readEnd(fixed),
    b = readEnd(moving);
  if (!a || !b || a.direction === b.direction) return;
  const pose = walkAlignment(b.origin, b.into, a.origin, a.into, false);
  const turned = minus(pose.movePoint(along(b.origin, b.adjacent, 1)), a.origin);
  const angle =
    (Math.atan2(Math.abs(cross(a.adjacent, turned)), -dot(a.adjacent, turned)) * 180) / Math.PI;
  return { a, b, pose, step: b.end.length - a.end.length, angle };
}
