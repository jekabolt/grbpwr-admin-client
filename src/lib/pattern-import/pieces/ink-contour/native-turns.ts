import { PATIMPORT, type PtMm } from '../../types';
import { WorkBudget } from '../../adapters/budget';
import { segNearest } from '../geom';
import { arcLengths, dist, pointAt } from '../grade/vec';
import { PointIndex } from './graph';

type Path = { points: PtMm[]; sizes: string[]; visibleTurns?: number[] };
const snap = PATIMPORT.snapMm;

/** A native dash path has a size even across its dash gaps. Reuse an interior turn
 * only when both ends of that same operation coincide with assembled vertices and
 * the complete operation follows a single arc of the selected ring in order. */
export function restoreNativeTurns(ring: PtMm[], paths: Path[], size: string) {
  const relevant = paths.filter((p) => p.points.length >= 2 && p.sizes.includes(size));
  if (!relevant.some((p) => p.visibleTurns?.length) || ring.length < 4) return ring;
  const index = new PointIndex(
    1,
    ring.map((p, i) => ({ ...p, i })),
  );
  const anchor = (p: PtMm) => {
    const hits = index.near(p, 0.001);
    return hits.length === 1 ? hits[0].i : undefined;
  };
  const arc = (a: number, b: number) =>
    a <= b ? ring.slice(a, b + 1) : [...ring.slice(a), ...ring.slice(0, b + 1)];
  const proposals = new Map<number, { end: number; points: PtMm[] }>();
  const budget = new WorkBudget();
  const seen = new Map<string, PtMm[]>();
  for (const path of relevant) {
    const pts = path.points;
    const start = anchor(pts[0]),
      end = anchor(pts[pts.length - 1]);
    if (start === undefined || end === undefined || start === end) continue;
    const forward = start < end;
    const key = [Math.min(start, end), Math.max(start, end)].join('/');
    budget.spend(pts.length, 'native PDF stroke comparisons');
    const normalized = forward ? pts : pts.slice().reverse();
    const previous = seen.get(key);
    if (
      path.sizes.length !== 1 ||
      (previous &&
        (previous.length !== pts.length || previous.some((p, i) => dist(p, normalized[i]) > 0.001)))
    )
      return ring;
    seen.set(key, normalized);
    if (!path.visibleTurns?.length) continue;
    const cum = arcLengths(pts),
      length = cum[cum.length - 1];
    if (!length) continue;
    for (const reverse of [false, true]) {
      const first = reverse ? end : start;
      budget.spend(ring.length + pts.length, 'native PDF stroke comparisons');
      const run = arc(first, reverse ? start : end),
        distances = arcLengths(run),
        total = distances[distances.length - 1];
      if (Math.abs(length - total) > snap || total < 1) continue;
      const along = (n: number) => total * (reverse ? 1 - cum[n] / length : cum[n] / length);
      // Check correspondence both ways so a long straight source segment cannot
      // conceal a detour between sparse PDF vertices.
      if (
        pts.some((p, i) => dist(p, pointAt(run, distances, along(i))) > 1.6) ||
        run.some(
          (p, i) =>
            dist(
              p,
              pointAt(
                pts,
                cum,
                length * (reverse ? 1 - distances[i] / total : distances[i] / total),
              ),
            ) > 1.6,
        )
      )
        continue;
      for (const i of path.visibleTurns) {
        const left = reverse ? i + 1 : i - 1,
          right = reverse ? i - 1 : i + 1;
        const nearest = (s: number) => {
          let lo = 0,
            hi = distances.length - 1;
          while (lo < hi) {
            const m = (lo + hi) >> 1;
            if (distances[m] < s) lo = m + 1;
            else hi = m;
          }
          return lo && s - distances[lo - 1] < distances[lo] - s ? lo - 1 : lo;
        };
        const l = nearest(along(left)),
          r = nearest(along(right));
        if (l >= r || dist(run[l], pts[left]) > snap || dist(run[r], pts[right]) > snap) continue;
        if (run.slice(l, r).some((p, j) => segNearest(pts[i], p, run[l + j + 1]).d <= snap))
          continue;
        const from = (first + l) % ring.length,
          to = (first + r) % ring.length;
        if (from === to) continue;
        const patch = [pts[left], pts[i], pts[right]];
        const other = proposals.get(from);
        if (other && (other.end !== to || other.points.some((p, j) => dist(p, patch[j]) > 0.001)))
          return ring;
        proposals.set(from, { end: to, points: patch });
      }
    }
  }
  if (!proposals.size) return ring;
  const out: PtMm[] = [];
  // A closed contour can start inside the span being replaced.
  const seam = [...proposals].find(([from, patch]) => from > patch.end)?.[0] ?? 0;
  const offset = (i: number) => (i - seam + ring.length) % ring.length;
  let next = 0;
  for (const [start, patch] of [...proposals].sort((a, b) => offset(a[0]) - offset(b[0]))) {
    const from = offset(start),
      end = offset(patch.end);
    if (from < next || end < from) return ring;
    for (let i = next; i < from; i++) out.push(ring[(i + seam) % ring.length]);
    out.push(...patch.points);
    next = end + 1;
  }
  for (let i = next; i < ring.length; i++) out.push(ring[(i + seam) % ring.length]);
  return out;
}
