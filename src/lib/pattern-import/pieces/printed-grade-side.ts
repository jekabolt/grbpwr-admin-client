import type { PtMm } from '../types';
import { SegIndex, sampleAlong } from '../semantics/geom';
import { cross, dist, dot, sub, unit } from './grade/vec';
import { CORNER_ARM_MM, fitLine } from './guard/geometry';
import { CUT_TOLERANCE_MM as tol } from './operator-cut';
import { simpleOuterRing } from './shared-outline';

function along(p: PtMm, d: PtMm, t: number) {
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}
function intersection(p: PtMm, d: PtMm, line: ReturnType<typeof fitLine>) {
  const det = cross(d, line.d);
  if (Math.abs(det) < 1e-6) return;
  return along(p, d, cross(sub(line.o, p), line.d) / det);
}
function support(a: PtMm, b: PtMm, ink: PtMm[], gap: number) {
  const dir = unit(sub(b, a)),
    length = dist(a, b);
  const marks = ink
    .filter((p) => Math.abs(cross(dir, sub(p, a))) <= tol)
    .map((p) => dot(dir, sub(p, a)))
    .filter((x) => x >= -tol && x <= length + tol)
    .sort((a, b) => a - b);
  return (
    marks.length >= 3 &&
    marks[0] <= tol &&
    length - marks[marks.length - 1] <= gap &&
    marks.every((v, i) => !i || v - marks[i - 1] <= gap)
  );
}
// A graded side can stay fixed for several sizes before the next step.
// Fit only the target size's marks. A ready neighbour can confirm the
// complete line but cannot supply a missing stretch or either turn.
export function printedSide(ring: PtMm[], ink: PtMm[], gap: number, anchors: PtMm[][]) {
  if (!ink.length || gap <= tol || gap >= CORNER_ARM_MM || anchors.length !== 2) return;
  const indices = anchors.map((pts) => new SegIndex([{ pts, closed: true }]));
  const n = ring.length,
    changes = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      a = ring[i],
      b = ring[j],
      prev = ring[(i + n - 1) % n],
      next = ring[(j + 1) % n];
    const length = dist(a, b),
      arm = CORNER_ARM_MM;
    if (length <= 2 * arm || dist(a, prev) < arm + gap || dist(b, next) < arm + gap) continue;
    const dir = unit(sub(b, a)),
      d1 = unit(sub(prev, a)),
      d2 = unit(sub(next, b));
    const interior = ink.filter((p) => {
      const delta = sub(p, a),
        s = dot(delta, dir);
      return s > arm && s < length - arm && Math.abs(cross(dir, delta)) <= gap;
    });
    if (interior.length < 3 || interior.some((p) => Math.abs(cross(dir, sub(p, a))) <= tol))
      continue;
    const line = fitLine(interior);
    if (interior.some((p) => Math.abs(cross(line.d, sub(p, line.o))) > tol)) continue;
    const u = intersection(a, d1, line),
      v = intersection(b, d2, line);
    if (
      !u ||
      !v ||
      Math.min(dist(u, a), dist(v, b)) <= tol ||
      Math.max(dist(u, a), dist(v, b)) > gap
    )
      continue;
    if (
      !support(v, u, ink, gap) ||
      !support(u, v, ink, gap) ||
      !support(u, along(u, d1, arm), ink, gap) ||
      !support(v, along(v, d2, arm), ink, gap)
    )
      continue;
    const pts = sampleAlong([u, v], false, tol);
    if (!indices.some((index) => pts.every((p) => index.nearest(p, tol) <= tol))) continue;
    changes.push({ i, j, u, v });
  }
  if (changes.length !== 1) return;
  const [{ i, j, u, v }] = changes;
  const points = ring.slice();
  points[i] = u;
  points[j] = v;
  return simpleOuterRing(points) ? { points, start: i, end: j } : undefined;
}
