import { dist, lerp, pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtPoint as P } from './fixture';
import type { WorkspaceOutlineCurve as Curve } from './workspace-pieces';

// The only changed polyline section on deletion is a → p → b.
// Matching each half to the projected foot also bounds the reverse deviation.
export function removalDeviation(ring: readonly P[], index: number) {
  const a = ring[(index + ring.length - 1) % ring.length]!,
    p = ring[index]!,
    b = ring[(index + 1) % ring.length]!;
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  return dist(p, lerp(a, b, t));
}

export function curvaturePath(points: readonly P[], unit: number, closed = false) {
  const path = pathOf(points, closed);
  if (!path || !(unit > 0)) return '';
  const n = Math.max(4, Math.min(800, Math.ceil(path.total / (unit * 8)))),
    h = path.total / n;
  let d = '';
  for (let i = closed ? 0 : 1; i < n; i++) {
    const p = pointAt(path, i * h),
      a = pointAt(path, (i - 1) * h),
      b = pointAt(path, (i + 1) * h);
    const x = b.x - a.x,
      y = b.y - a.y,
      l = dist(a, b);
    if (l < 1.8 * h) continue;
    const k = (2 * ((p.x - a.x) * y - (p.y - a.y) * x)) / (dist(a, p) * dist(b, p) * l);
    const len = (Math.max(-28, Math.min(28, k * 650)) * unit) / l;
    if (Math.abs(len * l) > unit * 0.2)
      d += 'M' + p.x + ',' + -p.y + 'l' + -y * len + ',' + -x * len;
  }
  return d;
}
export function validParameters(ts: readonly number[], count: number) {
  return (
    ts.length === count + 1 &&
    ts[0] === 0 &&
    ts[count] === 1 &&
    ts.every((v, i) => !i || v > ts[i - 1]!)
  );
}
export function parameters(c: Curve, count: number) {
  const ts = c.parameters;
  if (
    ts &&
    ts.length === count + 1 &&
    ts[0] === 0 &&
    ts[count] === 1 &&
    ts.every((v, i) => !i || v > ts[i - 1]!)
  )
    return ts;
  return Array.from({ length: count + 1 }, (_, i) => i / count);
}
export function splitCubic(
  c: Curve,
  a: P,
  b: P,
  ts: readonly number[],
  i: number,
  ratio: number,
  id: string,
) {
  const t = ts[i]! + (ts[i + 1]! - ts[i]!) * ratio;
  if (!(t > 0 && t < 1)) throw Error('Choose a position inside the curve.');
  const x = lerp(a, c.startControl, t),
    y = lerp(c.startControl, c.endControl, t),
    z = lerp(c.endControl, b, t);
  const u = lerp(x, y, t),
    v = lerp(y, z, t);
  return {
    point: lerp(u, v, t),
    curves: [
      {
        startId: c.startId,
        endId: id,
        startControl: x,
        endControl: u,
        parameters: [...ts.slice(0, i + 1).map((s) => s / t), 1],
      },
      {
        startId: id,
        endId: c.endId,
        startControl: v,
        endControl: z,
        parameters: [0, ...ts.slice(i + 1).map((s) => (s - t) / (1 - t))],
      },
    ],
  };
}
// Recombine a split only if the two individual cubics still describe one
// curve. Otherwise retain the material stations and use the explicit preview.
export function joinCubic(
  a: P,
  p: P,
  b: P,
  left: Curve,
  right: Curve,
  lt: readonly number[],
  rt: readonly number[],
): Curve | undefined {
  const l = dist(left.endControl, p),
    r = dist(right.startControl, p),
    t = l / (l + r);
  if (!(t > 1e-7 && t < 1 - 1e-7)) return;
  const c = {
    startId: left.startId,
    endId: right.endId,
    startControl: lerp(a, left.startControl, 1 / t),
    endControl: lerp(b, right.endControl, 1 / (1 - t)),
    parameters: [...lt.slice(0, -1).map((v) => v * t), ...rt.slice(1).map((v) => t + v * (1 - t))],
  };
  const check = splitCubic(c, a, b, [0, 1], 0, t, left.endId);
  if (
    Math.max(
      dist(check.point, p),
      dist(check.curves[0]!.endControl, left.endControl),
      dist(check.curves[1]!.startControl, right.startControl),
    ) > 0.001
  )
    return;
  return c;
}
