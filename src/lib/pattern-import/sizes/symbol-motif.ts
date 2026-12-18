import type { PtMm } from '../types';
import type { SymbolShape, Tile } from './printed-glyph';

// Fit all original path anchors and cubic handles to one affine image of the
// repeating legend pen. A per-symbol fit would discard the spaces between marks.
function fits(reference: PtMm[], target: PtMm[]) {
  const n = reference.length;
  let sx = 0,
    sy = 0,
    tx = 0,
    ty = 0;
  for (let i = 0; i < n; i++) {
    sx += reference[i].x;
    sy += reference[i].y;
    tx += target[i].x;
    ty += target[i].y;
  }
  sx /= n;
  sy /= n;
  tx /= n;
  ty /= n;
  let xx = 0,
    xy = 0,
    yy = 0,
    xu = 0,
    yu = 0,
    xv = 0,
    yv = 0;
  for (let i = 0; i < n; i++) {
    const x = reference[i].x - sx,
      y = reference[i].y - sy,
      u = target[i].x - tx,
      v = target[i].y - ty;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xu += x * u;
    yu += y * u;
    xv += x * v;
    yv += y * v;
  }
  const det = xx * yy - xy * xy;
  if (det < 1e-10) return undefined;
  const a = (yy * xu - xy * yu) / det,
    b = (xx * yu - xy * xu) / det,
    c = (yy * xv - xy * yv) / det,
    d = (xx * yv - xy * xv) / det;
  const trace = a * a + b * b + c * c + d * d,
    disc = Math.sqrt(Math.max(0, trace * trace - 4 * (a * d - b * c) ** 2));
  if ((trace - disc) / 2 < 0.65 ** 2 || (trace + disc) / 2 > 1.6 ** 2) return undefined;
  const project = (p: PtMm) => ({
    x: tx + a * (p.x - sx) + b * (p.y - sy),
    y: ty + c * (p.x - sx) + d * (p.y - sy),
  });
  if (
    reference.every((p, i) => {
      const q = project(p);
      return Math.hypot(q.x - target[i].x, q.y - target[i].y) < 0.01;
    })
  )
    return project;
}
export function fitMotif(marks: SymbolShape[], tile: Tile, repeats: number) {
  const ref = tile.template,
    n = ref?.length;
  if (!ref || !n || marks.length < n * repeats) return undefined;
  for (const direction of [1, -1])
    for (let phase = 0; phase < n; phase++) {
      const reference: PtMm[] = [],
        target: PtMm[] = [];
      for (let i = 0; i < marks.length; i++) {
        const k = phase + direction * i,
          r = ref[((k % n) + n) % n],
          m = marks[i];
        if (
          (r.type === 's' &&
            (r.cap !== m.cap || Math.abs((r.width ?? 0) - (m.width ?? 0)) > 0.01)) ||
          r.closed !== m.closed ||
          (r.curves ?? []).some((c, j) => c.anchor !== m.curves?.[j]?.anchor) ||
          r.type !== m.type ||
          r.anchors !== m.anchors ||
          r.points.length !== m.points.length
        )
          break;
        for (const p of r.points)
          reference.push({ x: p.x + Math.floor(k / n) * tile.period, y: p.y });
        target.push(...m.points);
        if (i === marks.length - 1) {
          const transform = fits(reference, target);
          if (transform) return { reference, transform };
        }
      }
    }
  return undefined;
}
