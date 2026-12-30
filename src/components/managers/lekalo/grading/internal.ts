import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import type { MarkRule } from './document';
import { inside, staysInside } from './containment';
export { staysInside } from './containment';

type Internal = NonNullable<MarkRule['from']['line']>;
export const rigidLine: NonNullable<MarkRule['shape']> = { x: 1, y: 1, angle: 0, pivot: 'center' };
export function lineBounds(points: readonly ShirtPoint[]) {
  if (points.length < 2) throw new Error('Review the internal line.');
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const { x, y } of points) {
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    y0 = Math.min(y, y0);
    y1 = Math.max(y, y1);
  }
  return { center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, width: x1 - x0, height: y1 - y0 };
}
export function linePivot(line: Internal, shape = rigidLine) {
  if (shape.pivot === 'center') return lineBounds(line.points).center;
  return line.points[shape.pivot === 'first' ? 0 : line.points.length - 1];
}
export function sameLine(a?: Internal, b?: Internal) {
  if (!a || !b) return !a && !b;
  const equal = (aa: readonly ShirtPoint[], bb: readonly ShirtPoint[]) =>
    aa.length === bb.length && aa.every((p, i) => dist(p, bb[i]) <= 1e-6);
  return (
    a.label === b.label &&
    a.allowance?.variant === b.allowance?.variant &&
    equal(a.allowance?.cut ?? [], b.allowance?.cut ?? []) &&
    equal(a.allowance?.sewing ?? [], b.allowance?.sewing ?? []) &&
    (a.group?.length ?? 0) === (b.group?.length ?? 0) &&
    (!a.group ||
      a.group.every(
        (v, i) => v.index === b.group?.[i].index && equal(v.points, b.group[i].points),
      )) &&
    a.closed === b.closed &&
    equal(a.points, b.points) &&
    equal(a.quadratic ?? [], b.quadratic ?? [])
  );
}

export function moveInternal(
  line: Internal,
  at: ShirtPoint,
  outline: readonly ShirtPoint[],
  shape = rigidLine,
) {
  const pivot = linePivot(line, shape);
  const angle = ((shape.angle % 360) * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  if (![shape.x, shape.y].every((n) => Number.isFinite(n) && n > 0) || !Number.isFinite(angle))
    throw new Error('Check the internal line dimensions and angle.');
  const transform = (p: ShirtPoint) => {
    const x = (p.x - pivot.x) * shape.x,
      y = (p.y - pivot.y) * shape.y;
    return { x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos };
  };
  const pts = line.points.map(transform);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[i + 1] ?? (line.closed ? pts[0] : undefined);
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !inside(p, outline) ||
      (q && !staysInside(p, q, outline))
    )
      throw new Error('Internal line crosses the cut. Review the position or dimensions.');
  }
  const controls = line.quadratic;
  const authoredQuadratic =
    controls && ([transform(controls[0]), transform(controls[1]), transform(controls[2])] as const);
  return { pts, authoredQuadratic };
}
