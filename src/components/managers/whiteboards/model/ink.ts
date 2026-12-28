import type { Point } from './camera';

// Limit subpixel noise in screen space without dropping the latest pen position.
export function sampleInk(points: Point[], p: Point, zoom: number) {
  const n = points.length;
  const last = points[n - 1];
  if (last && p.x === last.x && p.y === last.y) return;
  if (n > 1 && Math.hypot(last.x - points[n - 2].x, last.y - points[n - 2].y) * zoom < 1.5)
    points[n - 1] = p;
  else points.push(p);
}

// A quadratic between each pair of segment midpoints has matching tangents at
// both ends. Split on deliberate reversals to keep the tip of a check or arrow.
export function inkPath(points: Point[]) {
  if (!points.length) return '';
  const xy = (p: Point) => Math.round(p.x * 100) / 100 + ' ' + Math.round(p.y * 100) / 100;
  const last = points[points.length - 1];
  let d = 'M' + xy(points[0]);
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    const ux = b.x - a.x,
      uy = b.y - a.y,
      vx = c.x - b.x,
      vy = c.y - b.y;
    const turn = ux * vx + uy * vy;
    if (turn < -0.5 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) d += 'L' + xy(b);
    else d += 'Q' + xy(b) + ' ' + xy({ x: b.x + vx / 2, y: b.y + vy / 2 });
  }
  return d + 'L' + xy(last);
}
