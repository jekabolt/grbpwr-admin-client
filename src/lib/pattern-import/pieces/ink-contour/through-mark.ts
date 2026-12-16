import type { PtMm } from '../../types';
import { cross, dist, dot, sub, unit } from '../grade/vec';
import { visibleEdges } from '../source-visibility';

/** A ring traverses the interior of a finite mark once and keeps heading across it
 * throughout the whole band. Checking every visit catches switching to the mark
 * and returning, including when the first ring vertex falls inside the band. */
export function crossesMark(ring: readonly PtMm[], a: PtMm, b: PtMm, radius: number) {
  const length = dist(a, b);
  if (!length || !ring.length) return false;
  const axis = unit(sub(b, a));
  const local = (p: PtMm) => {
    const v = sub(p, a);
    return { x: dot(axis, v), y: cross(axis, v) };
  };
  const band = { minX: -radius, maxX: length + radius, minY: -radius, maxY: radius };
  let direction = 0,
    entries = 0,
    exits = 0,
    crossed = false;
  let from = local(ring[ring.length - 1]);
  for (const point of ring) {
    const to = local(point),
      dx = to.x - from.x,
      dy = to.y - from.y;
    const start = from;
    from = to;
    if (!dx && !dy) continue;
    const portion = visibleEdges([start, to], band, false);
    if (!portion) continue;
    if (Math.abs(dy) <= Math.abs(dx) || (direction && direction !== Math.sign(dy))) return false;
    direction = Math.sign(dy);
    const [lo, hi] = portion === true ? [0, 1] : portion[0];
    const y0 = start.y + lo * dy,
      y1 = start.y + hi * dy;
    // Count boundary *departures* on entry and *arrivals* on exit, even if a ring
    // vertex falls exactly on the boundary. Entering around a cap gives no proof.
    if (Math.abs(y0 + direction * radius) < 1e-8) entries++;
    else if (lo > 0) return false;
    if (Math.abs(y1 - direction * radius) < 1e-8) exits++;
    else if (hi < 1) return false;
    if (y0 * y1 <= 0) {
      const along = start.x - (start.y * dx) / dy;
      if (!(along > 0 && along < length)) return false;
      crossed = true;
    }
  }
  return crossed && entries === 1 && exits === 1;
}
