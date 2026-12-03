import { WorkBudget } from '../../adapters/budget';
import type { PtMm } from '../../types';
import { dist, segNearest } from '../geom';

export type ElasticGesture = { from: PtMm; to: PtMm; radiusMm: number };
const finite = (p: PtMm) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Repeat each drag against the preceding preview. The weight depends on arc
 * length, so a nearby parallel return is untouched. Original corners are kept. */
export function deformCornerPath(patch: PtMm[], gestures: ElasticGesture[]): PtMm[] | undefined {
  if (patch.length < 2 || !patch.every(finite)) return;
  let points = patch;
  const budget = new WorkBudget();
  try {
    for (const gesture of gestures) {
      if (
        !gesture ||
        !finite(gesture.from) ||
        !finite(gesture.to) ||
        !Number.isFinite(gesture.radiusMm) ||
        gesture.radiusMm <= 0
      )
        return;
      budget.spend(points.length, 'elastic stroke points');
      const stations = [0];
      let best = Infinity,
        at = 0,
        target = points[0];
      for (let i = 1; i < points.length; i++) {
        const length = dist(points[i - 1], points[i]);
        const hit = segNearest(gesture.from, points[i - 1], points[i]);
        if (hit.d < best) {
          best = hit.d;
          at = stations[i - 1] + hit.u * length;
          target = hit.q;
        }
        stations.push(stations[i - 1] + length);
      }
      const total = stations[stations.length - 1];
      const radius = Math.min(gesture.radiusMm, at, total - at);
      // The canvas supplies the projected grip, also binding each replay step
      // to the geometry produced by its predecessor.
      if (best > 1e-6 || radius <= 1e-6 || !Number.isFinite(total)) return;
      const delta = { x: gesture.to.x - target.x, y: gesture.to.y - target.y };
      const travel = Math.hypot(delta.x, delta.y);
      if (!travel) continue;
      // Subdivide sparse PDF edges as well. Smoothstep's second derivative
      // is bounded by 6; these chords err by at most 0.01 mm in the offset.
      const count = Math.max(2, Math.ceil(Math.sqrt((0.75 * travel) / 0.01)));
      budget.spend(2 * count + Math.ceil(travel), 'elastic stroke subdivisions');
      const cuts: number[] = [];
      for (let j = -count; j <= count; j++) cuts.push(at + (radius * j) / count);
      const next: PtMm[] = [points[0]];
      let j = 0;
      const displaced = (p: PtMm, station: number) => {
        const u = Math.max(0, 1 - Math.abs(station - at) / radius);
        const w = u * u * (3 - 2 * u);
        return w ? { x: p.x + w * delta.x, y: p.y + w * delta.y } : p;
      };
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          lo = stations[i - 1],
          hi = stations[i];
        while (j < cuts.length && cuts[j] < hi - 1e-9) {
          const station = cuts[j++];
          if (station <= lo + 1e-9) continue;
          const t = (station - lo) / (hi - lo);
          next.push(displaced({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, station));
        }
        next.push(i === points.length - 1 ? b : displaced(b, hi));
      }
      points = next;
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'InputTooLarge') return;
    throw error;
  }
  return points;
}
