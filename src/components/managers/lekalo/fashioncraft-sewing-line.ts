import type { Cdt2dEdge, Cdt2dPoint } from 'cdt2d';
import type { ShirtPoint } from './fixture';
import { zipperFoldPosition, type ZipperFold } from './zipper-fold';
import { foldAuthoredKnifePleat, insidePleatReturn, type KnifePleat } from './knife-pleat-pose';

export type NeedleStation = { point: ShirtPoint; node: number };
export type SewingLine = Readonly<{
  path: readonly NeedleStation[];
  cut: readonly ShirtPoint[];
  outward?: boolean;
  stitchOnly?: boolean;
  allowancePress?: Readonly<{ shellSide: -1 | 1; angleDegrees: number }>;
  hem?: boolean;
  pressed?: boolean;
  zipperFold?: ZipperFold;
  knifePleat?: Readonly<{
    outer: readonly NeedleStation[];
    inner: readonly NeedleStation[];
    boundary: readonly NeedleStation[];
  }>;
}>;

type FoldedPoint = readonly [number, number, number];

function nearestOnPath(point: ShirtPoint, path: readonly ShirtPoint[]) {
  let nearest: { point: ShirtPoint; distance: number; tangent: ShirtPoint } | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-8) continue;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length)),
    );
    const at = { x: a.x + dx * t, y: a.y + dy * t };
    const distance = Math.hypot(point.x - at.x, point.y - at.y);
    if (!nearest || distance < nearest.distance)
      nearest = { point: at, distance, tangent: { x: dx / length, y: dy / length } };
  }
  if (!nearest) throw new Error('The yoke sewing line needs a nonzero span.');
  return nearest;
}

export function addSewingLine(
  line: SewingLine,
  flat: Cdt2dPoint[],
  edges: Cdt2dEdge[],
  origin: ShirtPoint,
) {
  const toChart = ({ x, y }: ShirtPoint): Cdt2dPoint => [x - origin.x, y - origin.y];
  const toSource = ([x, y]: Cdt2dPoint): ShirtPoint => ({ x: x + origin.x, y: y + origin.y });
  const path = line.path.map(({ point }) => point);
  const paths = [
    line.path,
    ...(line.knifePleat ? [line.knifePleat.outer, line.knifePleat.inner] : []),
  ];
  for (const station of paths.flat()) {
    const [x, y] = toChart(station.point);
    const existing = flat.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 1e-6);
    station.node = existing >= 0 ? existing : flat.push([x, y]) - 1;
  }
  const creases: Cdt2dEdge[] = [];
  for (const ordered of paths) {
    for (let i = 1; i < ordered.length; i++) {
      const a = ordered[i - 1]!.node;
      const b = ordered[i]!.node;
      if (a === b) continue;
      const [ax, ay] = flat[a]!;
      const [bx, by] = flat[b]!;
      const dx = bx - ax;
      const dy = by - ay;
      const lengthSquared = dx * dx + dy * dy;
      const onEdge = flat.flatMap(([x, y], vertex) => {
        const t = ((x - ax) * dx + (y - ay) * dy) / lengthSquared;
        return t > 1e-8 && t < 1 - 1e-8 && Math.abs(dx * (y - ay) - dy * (x - ax)) < 1e-7
          ? [{ vertex, t }]
          : [];
      });
      const chain = [a, ...onEdge.sort((u, v) => u.t - v.t).map(({ vertex }) => vertex), b];
      for (let j = 1; j < chain.length; j++) creases.push([chain[j - 1]!, chain[j]!]);
    }
  }
  edges.push(...creases);
  if (line.stitchOnly)
    return { creases: line.allowancePress ? creases : [], fold: () => undefined };

  const axes: KnifePleat | undefined = line.knifePleat && {
    outer: [toChart(line.knifePleat.outer[0]!.point), toChart(line.knifePleat.outer.at(-1)!.point)],
    inner: [toChart(line.knifePleat.inner[0]!.point), toChart(line.knifePleat.inner.at(-1)!.point)],
  };
  function foldAllowance(local: Cdt2dPoint): FoldedPoint | undefined {
    const point = toSource(local);
    const match = nearestOnPath(point, path);
    if (match.distance < 1e-5 || match.distance > 22) return;
    const cut = nearestOnPath(match.point, line.cut).point;
    const tx = match.tangent.x;
    const ty = match.tangent.y;
    const normal = { x: -ty, y: tx };
    const width = (cut.x - match.point.x) * normal.x + (cut.y - match.point.y) * normal.y;
    const qx = point.x - match.point.x;
    const qy = point.y - match.point.y;
    const across = qx * normal.x + qy * normal.y;
    if (width * across <= 0 || Math.abs(across) > Math.abs(width) + 2.5) return;
    const endDistance = Math.min(
      Math.hypot(point.x - path[0]!.x, point.y - path[0]!.y),
      Math.hypot(point.x - path.at(-1)!.x, point.y - path.at(-1)!.y),
    );
    // Leave room for the neighboring operations at the underarm corners.
    const crownDistance = axes ? Math.abs(local[0] - axes.outer[1][0]) : Infinity;
    const crownBlend = Math.max(0, Math.min(1, (crownDistance - 50) / 28));
    const opening = line.hem ? 155 : 72 + 70 * crownBlend;
    const angle = Math.min(Math.max((endDistance - 12) / 18, 0), 1) * ((opening * Math.PI) / 180);
    // The middle ply reverses its material normal when the knife pleat turns.
    const outward = Boolean(line.outward) !== Boolean(axes && insidePleatReturn(local, axes));
    const shift = across * (Math.cos(angle) - 1);
    return [
      local[0] + normal.x * shift,
      local[1] + normal.y * shift,
      (outward ? 1 : -1) * Math.abs(across) * Math.sin(angle),
    ];
  }
  function fold(local: Cdt2dPoint): FoldedPoint | undefined {
    if (line.zipperFold) {
      const position = zipperFoldPosition(line.zipperFold, toSource(local));
      return position && [position[0] - origin.x, position[1] - origin.y, position[2]];
    }
    const allowance = foldAllowance(local);
    return axes ? foldAuthoredKnifePleat(local, axes, allowance) : allowance;
  }
  return { creases, fold };
}
