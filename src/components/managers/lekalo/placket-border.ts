import type { ShirtPoint } from './fixture';

/** The extreme edge at a station across the placket, in material millimetres. */
export function placketBorderAt(points: readonly ShirtPoint[], y: number, outward: number) {
  let border: number | undefined;
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % points.length]!;
    if (a.y === b.y || y < Math.min(a.y, b.y) || y >= Math.max(a.y, b.y)) continue;
    const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
    if (border === undefined || outward * x > outward * border) border = x;
  }
  return border;
}
