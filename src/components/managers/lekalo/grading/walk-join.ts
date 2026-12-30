import type { ShirtPoint } from '../fixture';
import { seamWalkContact, type SeamWalkPlan } from '../seam-walk';
import { walkAlignment } from '../walk-pattern-geometry';

type Section = SeamWalkPlan['sections'][number];
export type WalkAxis = 'a' | 'b';

// Both contacts are in the native piece frames, before any table placement.
// The seam plan already contains the sewing direction and any pleat breaks.
export function joinAt(section: Section, fraction: number) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) return;
  const a = seamWalkContact(section.a, fraction);
  const b = seamWalkContact(section.b, fraction);
  if (!a || !b) return;
  for (const { at, tangent } of [a, b]) {
    const length = Math.hypot(tangent.x, tangent.y);
    if (
      !Number.isFinite(length) ||
      length < 1e-8 ||
      !Number.isFinite(at.x) ||
      !Number.isFinite(at.y)
    )
      return;
  }
  return { a, b, pose: walkAlignment(b.at, b.tangent, a.at, a.tangent, false) };
}

// Project only onto sewn runs. A straight line across a fold (or between two
// pieces) would create fictitious material and corrupt the common time.
export function nearestWalkStation(
  plan: SeamWalkPlan,
  axis: WalkAxis,
  id: string,
  q: ShirtPoint,
  progress: number,
) {
  let nearest: { distance: number; progress: number } | undefined;
  for (const [i, section] of plan.sections.entries()) {
    const runs = section[axis];
    const start = runs[0].stations[0].arcMm;
    const length = runs.at(-1)!.stations.at(-1)!.arcMm - start;
    if (!(length > 0)) continue;
    const from = plan.stops[i].progress;
    const to = plan.stops[i + 1].progress;
    for (const run of runs) {
      if (run.pieceId !== id) continue;
      for (let j = 1; j < run.stations.length; j++) {
        const a = run.stations[j - 1],
          b = run.stations[j];
        const dx = b.pointMm.x - a.pointMm.x,
          dy = b.pointMm.y - a.pointMm.y;
        const x = q.x - a.pointMm.x,
          y = q.y - a.pointMm.y;
        const len2 = dx * dx + dy * dy;
        if (!(len2 > 1e-16)) continue;
        const t = Math.max(0, Math.min(1, (x * dx + y * dy) / len2));
        const distance = Math.hypot(x - t * dx, y - t * dy);
        const offset = a.arcMm - start + t * (b.arcMm - a.arcMm);
        const next = from + (to - from) * Math.max(0, Math.min(1, offset / length));
        if (!Number.isFinite(next) || !Number.isFinite(distance)) continue;
        if (
          !nearest ||
          distance < nearest.distance - 1e-7 ||
          (Math.abs(distance - nearest.distance) <= 1e-7 &&
            Math.abs(next - progress) < Math.abs(nearest.progress - progress))
        )
          nearest = { distance, progress: next };
      }
    }
  }
  return nearest;
}
