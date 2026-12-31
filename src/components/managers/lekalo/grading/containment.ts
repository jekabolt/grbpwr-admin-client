import { distanceToPolyline, lerp, pointInRing } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

// Endpoints alone cannot detect an excursion across a concave cut.
// Split at every boundary intersection and check each open subsegment.
export function staysInside(
  a: ShirtPoint,
  b: ShirtPoint,
  outline: readonly ShirtPoint[],
  tolerance = 1e-6,
) {
  return !outsideSection(a, b, outline, tolerance);
}
export function outsideSection(
  a: ShirtPoint,
  b: ShirtPoint,
  outline: readonly ShirtPoint[],
  tolerance = 1e-6,
) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len2 = dx * dx + dy * dy;
  if (len2 < 1e-16) return;
  const stops = [0, 1];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i],
      q = outline[(i + 1) % outline.length];
    const vx = q.x - p.x,
      vy = q.y - p.y,
      px = p.x - a.x,
      py = p.y - a.y;
    const cross = dx * vy - dy * vx;
    if (Math.abs(cross) < 1e-12) {
      if (Math.abs(px * dy - py * dx) > 1e-8) continue;
      for (const v of [p, q]) {
        const t = ((v.x - a.x) * dx + (v.y - a.y) * dy) / len2;
        if (t > 0 && t < 1) stops.push(t);
      }
      continue;
    }
    const t = (px * vy - py * vx) / cross,
      u = (px * dy - py * dx) / cross;
    if (t > 0 && t < 1 && u >= -1e-10 && u <= 1 + 1e-10) stops.push(t);
  }
  stops.sort((x, y) => x - y);
  for (let i = 1; i < stops.length; i++) {
    if (stops[i] - stops[i - 1] < 1e-10) continue;
    const mid = lerp(a, b, (stops[i] + stops[i - 1]) / 2);
    if (!inside(mid, outline, tolerance))
      return [lerp(a, b, stops[i - 1]!), mid, lerp(a, b, stops[i]!)];
  }
}
export function inside(p: ShirtPoint, outline: readonly ShirtPoint[], tolerance = 1e-6) {
  return pointInRing(p, outline) || distanceToPolyline(p, outline, true) < tolerance;
}
