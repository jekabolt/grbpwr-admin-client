import { lerp, pathOf } from 'lib/grade-map/geom';
import { openPathSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import type { ShirtPoint } from './fixture';

export type PatternSide = 'left' | 'right';
export type AlignmentAxis = 'horizontal' | 'vertical';

export function parallelPatternPath(
  points: readonly ShirtPoint[],
  distanceMm: number,
  side: PatternSide,
) {
  if (!Number.isFinite(distanceMm) || distanceMm <= 0) return;
  const path = pathOf(points, false);
  if (!path || path.pts.length !== points.length) return;
  const outward = side === 'left' ? 1 : -1;
  const normals = points.slice(1).map((b, i) => {
    const a = points[i]!;
    const length = path.cum[i + 1]! - path.cum[i]!;
    return { x: (outward * (a.y - b.y)) / length, y: (outward * (b.x - a.x)) / length };
  });
  const shifted: ShirtPoint[] = [];
  for (const [i, point] of points.entries()) {
    const before = normals[Math.max(0, i - 1)]!;
    const after = normals[Math.min(i, normals.length - 1)]!;
    const denominator = 1 + before.x * after.x + before.y * after.y;
    // A turn near 180° has no stable intersection between the two shifted lines.
    if (denominator < 0.125) return;
    const strength = distanceMm / denominator;
    const next = {
      x: point.x + strength * (before.x + after.x),
      y: point.y + strength * (before.y + after.y),
    };
    const prior = shifted.at(-1);
    const original = points[i - 1];
    if (
      prior &&
      original &&
      (point.x - original.x) * (next.x - prior.x) + (point.y - original.y) * (next.y - prior.y) <= 0
    )
      return;
    shifted.push(next);
  }
  return openPathSelfIntersects(shifted) ? undefined : shifted;
}

export type PatternDivision = Readonly<{
  segment: number;
  ratio: number;
  at: ShirtPoint;
}>;

export function equalPatternDivision(points: readonly ShirtPoint[], count: number) {
  if (!Number.isSafeInteger(count) || count < 2 || count > 100) return;
  const path = pathOf(points, false);
  if (!path || path.pts.length !== points.length || path.total / count < 0.05) return;
  const lengthMm = path.total / count;
  const divisions: PatternDivision[] = [];
  let segment = 0;
  for (let i = 1; i < count; i++) {
    const distance = i * lengthMm;
    while (path.cum[segment + 1]! < distance - 1e-8) segment++;
    const start = path.cum[segment]!;
    const end = path.cum[segment + 1]!;
    const ratio = Math.max(0, Math.min(1, (distance - start) / (end - start)));
    divisions.push({ segment, ratio, at: lerp(points[segment]!, points[segment + 1]!, ratio) });
  }
  return { lengthMm, divisions };
}

export function alignedPatternPoints(points: readonly ShirtPoint[], axis: AlignmentAxis) {
  const anchor = points[0];
  if (!anchor || points.length < 2) return;
  return points.map((point) =>
    axis === 'horizontal' ? { x: point.x, y: anchor.y } : { x: anchor.x, y: point.y },
  );
}

/** Resolve a displayed point back into the source chart without discarding existing piece edits. */
export function sourcePatternPoint(
  from: ShirtPoint,
  target: ShirtPoint,
  project: (point: ShirtPoint) => ShirtPoint,
) {
  let point = from;
  const step = 0.001;
  for (let i = 0; i < 12; i++) {
    const current = project(point);
    const dx = target.x - current.x,
      dy = target.y - current.y;
    if (Math.hypot(dx, dy) <= 0.001) return point;
    const px = project({ x: point.x + step, y: point.y });
    const py = project({ x: point.x, y: point.y + step });
    const xx = (px.x - current.x) / step,
      xy = (py.x - current.x) / step;
    const yx = (px.y - current.y) / step,
      yy = (py.y - current.y) / step;
    const determinant = xx * yy - xy * yx;
    if (Math.abs(determinant) < 1e-6) return;
    point = {
      x: point.x + (dx * yy - dy * xy) / determinant,
      y: point.y + (dy * xx - dx * yx) / determinant,
    };
  }
}
