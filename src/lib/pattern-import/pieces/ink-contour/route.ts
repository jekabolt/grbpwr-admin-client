// Stage 4, «route through points» (operator-closing-plan): the operator clicks two printed marks of
// the size's own pen on the outline, either side of a stretch the outline does not follow (BACK
// 46 on Harrington: a 122.7 mm chord across the hem, up to 2 mm off its print). The stretch between
// them is replaced by a path through the size's own marks only — no chord, no other size's line.
//
// The path is the cheapest through the marks: a step along one printed stroke costs its length, a
// step from one mark to another (the gap of a dashed or glyph pen) costs its length squared, so
// the path hops from each mark to its neighbour rather than cutting across. No new number: the ends
// lie on the outline within `PATIMPORT.snapMm`, like the corner's ends. What the operator weighs
// before keeping it is shown with the preview: the route's length and its longest gap between
// printed marks (the most it can be off its print).
import { PATIMPORT, type PtMm } from '../../types';
import { segIntersect } from '../geom';
import { dist } from '../grade/vec';
import { nearestOnRing } from './corner';

export type RoutePatch =
  | { error: string }
  | { points: PtMm[]; patch: PtMm[]; mm: number; gapMm: number };

/** The cheapest path from `a` to `b` over the vertices of `lines`: along a line a step costs its
 *  length, between any two marks it costs the length squared. Null when `a` or `b` is no vertex. */
export function routeThroughMarks(
  lines: PtMm[][],
  a: PtMm,
  b: PtMm,
): { path: PtMm[]; gapMm: number } | null {
  // If both clicks identify one continuous source stroke, follow its own paint order.
  // A second line passing nearby is not a continuation of that stroke.
  const continuous = lines.flatMap((line) => {
    const start = line.findIndex((p) => dist(p, a) < 1e-6);
    const end = line.findIndex((p) => dist(p, b) < 1e-6);
    if (
      start < 0 ||
      end < 0 ||
      start === end ||
      line.some((p, i) => (i !== start && dist(p, a) < 1e-6) || (i !== end && dist(p, b) < 1e-6))
    )
      return [];
    const path = line.slice(Math.min(start, end), Math.max(start, end) + 1);
    return [start <= end ? path : path.reverse()];
  });
  if (continuous.length) {
    const path = continuous[0];
    if (
      continuous.some(
        (row) => row.length !== path.length || row.some((p, i) => dist(p, path[i]) > 1e-6),
      )
    )
      return null;
    return { path, gapMm: 0 };
  }
  const pts: PtMm[] = [];
  const next: number[] = []; // index of the next vertex on the same line, or -1
  for (const line of lines)
    line.forEach((p, j) => {
      pts.push(p);
      next.push(j + 1 < line.length ? pts.length : -1);
    });
  const n = pts.length;
  const ia = pts.findIndex((p) => dist(p, a) < 1e-6);
  const ib = pts.findIndex((p) => dist(p, b) < 1e-6);
  if (ia < 0 || ib < 0) return null;
  const prev = new Int32Array(n).fill(-1);
  const along = new Uint8Array(n); // 1: reached along its line from prev
  const cost = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  cost[ia] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || cost[i] < cost[u])) u = i;
    if (u < 0 || cost[u] === Infinity || u === ib) break;
    done[u] = 1;
    for (let v = 0; v < n; v++) {
      if (done[v]) continue;
      const d = dist(pts[u], pts[v]);
      const onLine = next[u] === v || next[v] === u;
      const c = cost[u] + (onLine ? d : d * d);
      if (c < cost[v]) {
        cost[v] = c;
        prev[v] = u;
        along[v] = onLine ? 1 : 0;
      }
    }
  }
  if (cost[ib] === Infinity) return null;
  const path: PtMm[] = [];
  let gapMm = 0;
  for (let v = ib; v >= 0; v = prev[v]) {
    path.push(pts[v]);
    if (prev[v] >= 0 && !along[v]) gapMm = Math.max(gapMm, dist(pts[v], pts[prev[v]]));
  }
  return { path: path.reverse(), gapMm };
}

/**
 * Replace the stretch of `ring` between the marks `from` and `to` that holds the marked fault
 * `issue` by the route through the size's own marks `lines`. Both marks must be vertices of
 * `lines` and lie on the outline within snap.
 */
export function routePatch(
  ring: PtMm[],
  issue: PtMm,
  from: PtMm,
  to: PtMm,
  lines: PtMm[][],
): RoutePatch {
  return replaceStretch(ring, issue, from, to, (a, b) => routeThroughMarks(lines, a, b));
}

/** The explicit PDF route replaces only the local arc around the reviewed place. */
export function spliceRoute(ring: PtMm[], issue: PtMm, path: PtMm[]): RoutePatch {
  const from = path[0],
    to = path.at(-1);
  if (!from || !to) return { error: 'Choose the start and end of the printed stretch.' };
  return replaceStretch(
    ring,
    issue,
    from,
    to,
    (a) => ({ path: a === from ? path : path.slice().reverse(), gapMm: 0 }),
    true,
  );
}

function replaceStretch(
  ring: PtMm[],
  issue: PtMm,
  from: PtMm,
  to: PtMm,
  makeRoute: (a: PtMm, b: PtMm) => { path: PtMm[]; gapMm: number } | null,
  local = false,
): RoutePatch {
  const snap = PATIMPORT.snapMm;
  if (ring.length < 3 || dist(from, to) < 1e-6)
    return { error: 'Choose two different printed marks of this size.' };
  let lo = nearestOnRing(ring, from),
    hi = nearestOnRing(ring, to);
  if (!local && Math.max(lo.d, hi.d) > snap)
    return { error: 'Choose both marks where the outline still follows the printed stroke.' };
  const n = ring.length,
    wrap = (x: number) => (x + n) % n,
    offset = (h: typeof lo) => h.index + h.u;
  let [a, b] = [from, to];
  // the replaced stretch is the one between the two marks that holds the marked fault
  if (wrap(offset(nearestOnRing(ring, issue)) - offset(lo)) > wrap(offset(hi) - offset(lo))) {
    [lo, hi] = [hi, lo];
    [a, b] = [b, a];
  }
  const route = makeRoute(a, b);
  if (!route) return { error: 'No printed marks of this size join the two points.' };
  const clean = (points: PtMm[]) => points.filter((p, i) => !i || dist(p, points[i - 1]) > 1e-6);
  const patch = clean([lo.q, ...route.path, hi.q]);
  // the vertices after `hi` up to `lo`; both on one segment, `hi` past `lo`: the whole ring
  let count = wrap(lo.index - hi.index);
  if (!count && offset(hi) >= offset(lo)) count = n;
  const rest: PtMm[] = [];
  for (let k = 1; k <= count; k++) rest.push(ring[(hi.index + k) % n]);
  const unchanged = [hi.q, ...rest, lo.q];
  if (local) {
    const length = (points: PtMm[]) =>
      points.slice(1).reduce((s, p, i) => s + dist(points[i], p), 0);
    if (2 * length(unchanged) < length([...ring, ring[0]]))
      return {
        error: 'The marked place is outside the trace. Start before it and finish beyond it.',
      };
  }
  for (let i = 1; i < patch.length; i++)
    for (let j = 1; j < unchanged.length; j++) {
      const h = segIntersect(patch[i - 1], patch[i], unchanged[j - 1], unchanged[j]);
      if (h && dist(h.p, lo.q) > 1e-6 && dist(h.p, hi.q) > 1e-6)
        return { error: 'The route crosses the rest of the outline.' };
    }
  let mm = 0;
  for (let i = 1; i < patch.length; i++) mm += dist(patch[i - 1], patch[i]);
  const points = clean([...patch, ...rest]);
  if (points.length > 1 && dist(points[0], points[points.length - 1]) <= 1e-6) points.pop();
  return { points, patch, mm, gapMm: route.gapMm };
}
