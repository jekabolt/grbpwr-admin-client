import { z } from 'zod';
import type { ShirtPoint } from './fixture';

const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const region = z
  .object({
    pieceId: z.string().min(1),
    kind: z.enum(['area', 'line']),
    points: z.array(point).min(2).max(256),
    widthMm: z.number().finite().positive().optional(),
  })
  .refine((r) => (r.kind === 'area' ? r.points.length >= 3 : r.widthMm !== undefined));
export const ironSchema = z.object({
  upper: region,
  lower: region,
  side: z.union([z.literal(1), z.literal(-1)]),
  beforePlay: z.literal(true).optional(),
});
export type Iron = z.infer<typeof ironSchema>;
export type IronRegion = Iron['upper'];
export type LayerPress = Iron & { id: string };

export function corners(a: ShirtPoint, b: ShirtPoint) {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
}

export function mapIron(press: Iron, map: (pieceId: string, p: ShirtPoint) => ShirtPoint): Iron {
  const transform = (r: IronRegion) => ({ ...r, points: r.points.map((p) => map(r.pieceId, p)) });
  return {
    upper: transform(press.upper),
    lower: transform(press.lower),
    side: press.side,
    ...(press.beforePlay && { beforePlay: press.beforePlay }),
  };
}

function edges(r: IronRegion) {
  const pts = r.points;
  return pts
    .slice(r.kind === 'area' ? 0 : 1)
    .map((b, i) => [pts[(i + (r.kind === 'area' ? pts.length - 1 : 0)) % pts.length]!, b] as const);
}
function distanceSquared(a: ShirtPoint, b: ShirtPoint, p: ShirtPoint) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  return (p.x - a.x - t * x) ** 2 + (p.y - a.y - t * y) ** 2;
}
export function regionTest(r: IronRegion) {
  const segments = edges(r);
  if (r.kind === 'line') {
    const squared = (r.widthMm! / 2) ** 2;
    return (p: ShirtPoint) => segments.some(([a, b]) => distanceSquared(a, b, p) <= squared);
  }
  return (p: ShirtPoint) => {
    let inside = false;
    for (const [a, b] of segments) {
      if (distanceSquared(a, b, p) === 0) return true;
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y))
        inside = !inside;
    }
    return inside;
  };
}
export function regionsOverlap(a: IronRegion, b: IronRegion) {
  if (a.pieceId !== b.pieceId) return false;
  if (a.points.some(regionTest(b)) || b.points.some(regionTest(a))) return true;
  const gap2 = (((a.widthMm ?? 0) + (b.widthMm ?? 0)) / 2) ** 2;
  function cross(p: ShirtPoint, q: ShirtPoint, r: ShirtPoint) {
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  }
  const other = edges(b);
  return edges(a).some(([p, q]) =>
    other.some(
      ([v, w]) =>
        (cross(p, q, v) * cross(p, q, w) < 0 && cross(v, w, p) * cross(v, w, q) < 0) ||
        Math.min(
          distanceSquared(p, q, v),
          distanceSquared(p, q, w),
          distanceSquared(v, w, p),
          distanceSquared(v, w, q),
        ) <= gap2,
    ),
  );
}
