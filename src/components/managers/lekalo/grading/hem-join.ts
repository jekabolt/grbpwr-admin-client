import { dist, pathOf, project, pointAt, pointInRing } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from '../fixture';
import type { ShirtHemStrip } from '../edge-finishing';
import type { readEnd } from './seam-ends';

type End = NonNullable<ReturnType<typeof readEnd>>;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const along = (p: Point, d: Point, s: number) => ({ x: p.x + d.x * s, y: p.y + d.y * s });
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });

// Work in the plane of the individual piece before rotating the pair together.
// For two equal turns the visible inner edge is the first crease, not the raw cut.
export function hemAt(
  r: End,
  cut: readonly Point[],
  sewing: readonly Point[],
  turns: 1 | 2,
  strips?: readonly ShirtHemStrip[],
) {
  const shell = pathOf(cut, true),
    ring = pathOf(sewing, true);
  if (!shell || !ring || r.end.length < 0.1) return;
  const raw = r.end.point;
  const matches = (strips ?? []).filter((strip) => {
    const span = pathOf(strip.cut, false);
    return span && project(span, raw).d < 0.01;
  });
  if (strips?.length && matches.length !== 1) return;
  const saved = matches[0];
  if (saved?.waistbandId) return;
  let root = r.origin,
    tangent = r.adjacent;
  if (saved) {
    const span = pathOf(saved.sewing, false);
    if (!span) return;
    const d = minus(span.pts[1], span.pts[0]);
    tangent = along({ x: 0, y: 0 }, d, Math.sign(dot(d, r.adjacent)) / span.total);
    if (dot(tangent, r.adjacent) < 0.999) return;
    const anchor = dot(d, r.adjacent) > 0 ? span.pts[0] : span.pts[1];
    const inset = dot(minus(anchor, root), r.into);
    if (
      inset < -0.01 ||
      dist(anchor, along(root, r.into, inset)) > 0.01 ||
      project(ring, anchor).d > 0.01
    )
      return;
    root = anchor;
    turns = saved.turns;
  }
  const normal = { x: -tangent.y, y: tangent.x };
  const width = dot(minus(raw, root), normal);
  const height = Math.abs(width) / turns;
  if (height < 0.1 || !Number.isFinite(height)) return;
  const creaseEnd = along(root, tangent, Math.min(25, 2 * height));
  // A local straight turn cannot describe a curved hem, a dart or a placket
  // crossing the inspection window. Verify both lines, including any bends.
  const length = dist(root, creaseEnd);
  const path = project(shell, raw);
  const sign = dot(minus(pointAt(shell, path.s + 0.05), raw), tangent) > 0 ? 1 : -1;
  const axis = saved && pathOf(saved.sewing, false);
  for (let i = 0; i <= Math.ceil(length); i++) {
    const s = (i * length) / Math.ceil(length);
    if (
      dist(pointAt(shell, path.s + sign * s), along(raw, tangent, s)) > 0.05 ||
      project(axis || ring, along(root, tangent, s)).d > 0.05
    )
      return;
  }
  const start = turns === 1 ? raw : along(root, minus(raw, root), 0.5);
  const folded = along(start, normal, (-2 * width) / turns);
  const inner = along(folded, tangent, length);
  if (!pointInRing(folded, shell.pts) || !pointInRing(inner, shell.pts)) return;
  return { root, folded, inner, creaseEnd, turns, height, saved: !!saved };
}
