import { PATIMPORT, type PtMm } from '../types';
import { dist, pointInPoly, polyLen, resample, SegGrid, segIntersect, segNearest } from './geom';
import { EXC_DEPTH_MAX_MM } from './gfit/outline';
import { CUT_TOLERANCE_MM as tol } from './operator-cut';
import { ringDefects } from './shared-outline';

// A snapped join may leave a single crossed edge. Keep both original sides up to
// their actual intersection. Never remove a loop larger than the snap tolerance.
function simpleFill(fill: PtMm[]) {
  const defects = ringDefects(fill, 2);
  if (!defects.length) return fill;
  const d = defects[0];
  if (defects.length !== 1 || d.kind !== 'crosses') return;
  const n = fill.length;
  const i = d.other - d.at === 2 ? d.at : d.at + n - d.other === 2 ? d.other : undefined;
  if (i == null) return;
  const at = (k: number) => fill[(i + k) % n];
  const hit = segIntersect(at(0), at(1), at(2), at(3));
  if (!hit || Math.max(dist(hit.p, at(1)), dist(hit.p, at(2))) > PATIMPORT.snapMm) return;
  const ring = [...fill.slice(i), ...fill.slice(0, i)];
  ring.splice(1, 2, hit.p);
  if (!ringDefects(ring, 1).length) return ring;
}

function near(lines: PtMm[][], closed: boolean) {
  const grid = new SegGrid(5);
  lines.forEach((line, i) => grid.addPolyline(i, line, closed));
  return (p: PtMm) => {
    let found = false;
    grid.near(p, tol, (i, j) => {
      const l = lines[i];
      if (!found && segNearest(p, l[j], l[(j + 1) % l.length]).d <= tol) found = true;
    });
    return found;
  };
}

// Choose only between this size's two original proposals. Require a continuous
// inward turn longer than a semicircle on its chord, on this size's strokes and
// the same two independent outlines. Every other changed span needs support too.
export function sharedRecess(
  fill: PtMm[],
  shown: PtMm[],
  own: PtMm[][],
  anchors: { rank: number; outer: PtMm[] }[],
) {
  if (!own.length || anchors.length < 2 || polyLen(fill, true) <= polyLen(shown, true)) return;
  const points = simpleFill(fill);
  if (!points) return;
  const onShown = near([shown], true),
    onOwn = near(own, false);
  const samples = resample(points, tol, true);
  const start = samples.findIndex(onShown);
  if (start < 0) return;
  const walk = [...samples.slice(start), ...samples.slice(0, start)];
  const changed = walk.map((p) => !onShown(p));
  const printed = walk.map((p, i) => changed[i] && onOwn(p));
  const witnesses = anchors.flatMap((a) => {
    const ring = simpleFill(a.outer);
    if (!ring) return [];
    const on = near([ring], true);
    return { rank: a.rank, hits: walk.map((p, i) => changed[i] && on(p)) };
  });
  const inside = walk.map((p, i) => printed[i] && pointInPoly(p, shown));
  for (const a of witnesses)
    for (const b of witnesses) {
      if (a.rank >= b.rank) continue;
      if (changed.some((v, i) => v && !printed[i] && !(a.hits[i] && b.hits[i]))) continue;
      let first = -1;
      for (let i = 0; i <= walk.length; i++) {
        if (inside[i] && a.hits[i] && b.hits[i]) {
          if (first < 0) first = i;
          continue;
        }
        if (first < 0) continue;
        const left = walk[first],
          right = walk[i - 1];
        if (
          (i - first - 1) * tol > (Math.PI / 2) * dist(left, right) &&
          walk.slice(first, i).some((p) => segNearest(p, left, right).d > EXC_DEPTH_MAX_MM)
        )
          return { points, from: [a.rank, b.rank] };
        first = -1;
      }
    }
}

// A straight shortcut may already be present in the flood result. Only splice a
// path that two printed sizes traverse vertex for vertex in the same direction.
// Keep the target's endpoints and reject competing routes or a graded bend.
export function restoreRecess(
  fill: PtMm[],
  shown: PtMm[],
  own: PtMm[][],
  anchors: { rank: number; outer: PtMm[] }[],
) {
  if (!own.length || anchors.length < 2) return;
  const target = simpleFill(fill);
  if (!target) return;
  const on = near([target], true);
  const key = (p: PtMm) => p.x + ',' + p.y;
  const sources = anchors.flatMap((a) => {
    const ring = simpleFill(a.outer);
    return ring ? [{ ...a, outer: ring, index: new Map(ring.map((p, i) => [key(p), i])) }] : [];
  });
  let result: { points: PtMm[]; from: number[] } | undefined;
  let previous: string | undefined;
  for (const a of sources) {
    const start = a.outer.findIndex(on);
    if (start < 0) continue;
    const walk = [...a.outer.slice(start), ...a.outer.slice(0, start + 1)];
    let last = 0;
    for (let i = 1; i < walk.length; i++) {
      if (!on(walk[i])) continue;
      const first = last;
      last = i;
      if (i - first < 2) continue;
      const arc = walk.slice(first, i + 1);
      if (!arc.some((p) => segNearest(p, walk[first], walk[i]).d > EXC_DEPTH_MAX_MM)) continue;
      const b = sources.find((b) => {
        if (b.rank <= a.rank) return false;
        const j = b.index.get(key(arc[0]));
        return (
          j !== undefined && arc.every((p, k) => dist(p, b.outer[(j + k) % b.outer.length]) === 0)
        );
      });
      if (!b) continue;
      const endIndex = (p: PtMm) => {
        let best = -1,
          d = tol;
        for (let j = 0; j < target.length; j++) {
          const gap = dist(p, target[j]);
          if (gap <= d) {
            best = j;
            d = gap;
          }
        }
        return best;
      };
      const l = endIndex(walk[first]),
        r = endIndex(walk[i]);
      if (l < 0 || r < 0 || l === r) continue;
      const ring = [...target.slice(l), ...target.slice(0, l)];
      const end = (r - l + ring.length) % ring.length;
      if (ring.slice(1, end).some((p) => segNearest(p, ring[0], ring[end]).d > tol)) continue;
      const proposed = [ring[0], ...arc.slice(1, -1), ...ring.slice(end)];
      if (ringDefects(proposed, 1).length) continue;
      const pair = [a, b];
      if (!sharedRecess(proposed, target, own, pair) || !sharedRecess(proposed, shown, own, pair))
        continue;
      const signature = arc.map(key).join('|');
      if (previous && previous !== signature) return;
      previous = signature;
      result = { points: proposed, from: [a.rank, b.rank] };
    }
  }
  return result;
}
