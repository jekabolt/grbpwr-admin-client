import { z } from 'zod';
import { distanceToPolyline, pointInRing, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, type PatternMark } from './pattern-marks';

export const clothFoldSchema = z.object({
  side: z.union([z.literal(-1), z.literal(1)]),
  toward: z.enum(['inside', 'outside']),
  angle: z.number().min(5).max(175),
});
export type ClothFold = z.infer<typeof clothFoldSchema>;
export type FoldPoint = readonly [number, number, number];
export type ClothFoldLine = Readonly<{
  id: string;
  pieceId: string;
  path: readonly ShirtPoint[];
  fold: ClothFold;
}>;

export const initialClothFold: ClothFold = { side: 1, toward: 'inside', angle: 90 };
const length = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const mix = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

type FoldSide = ClothFold['side'];
type FoldAxis = Readonly<{
  path: readonly [ShirtPoint, ShirtPoint];
  flaps: Readonly<Record<FoldSide, readonly ShirtPoint[]>>;
  smallerSide: FoldSide;
  singleSpan: boolean;
}>;

export function usableFoldLine(path: readonly ShirtPoint[]) {
  if (path.length < 2 || !path.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))
    return false;
  const a = path[0]!;
  const b = path.at(-1)!;
  const size = length(a, b);
  return (
    size >= 2 &&
    path.every(
      ({ x, y }) => Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / size < 0.1,
    )
  );
}

/** Extend the selected straight guide to the two cut edges of its connected span. */
export function resolveFoldAxis(
  path: readonly ShirtPoint[],
  cut: readonly ShirtPoint[],
): FoldAxis | undefined {
  if (!usableFoldLine(path) || cut.length < 3) return;
  const a = path[0]!;
  const b = path.at(-1)!;
  const size = length(a, b);
  const x = (b.x - a.x) / size;
  const y = (b.y - a.y) / size;
  const across = (p: ShirtPoint) => (p.y - a.y) * x - (p.x - a.x) * y;
  const along = (p: ShirtPoint) => (p.x - a.x) * x + (p.y - a.y) * y;
  const at = (t: number): ShirtPoint => ({ x: a.x + x * t, y: a.y + y * t });
  const tolerance = 1e-6;
  const hits = cut
    .flatMap((u, edge) => {
      const v = cut[(edge + 1) % cut.length]!;
      const start = across(u);
      const end = across(v);
      if (start >= -tolerance === end >= -tolerance) return [];
      const point = mix(u, v, start / (start - end));
      return [{ point, t: along(point), edge }];
    })
    .sort((u, v) => u.t - v.t);
  for (let i = 0; i + 1 < hits.length; i++) {
    const start = hits[i]!;
    const end = hits[i + 1]!;
    // DXF guides and the simplified fitting boundary can differ by a fraction of a mm.
    if (start.t > 0.25 || end.t < size - 0.25 || end.t - start.t < 2) continue;
    const middle = at((start.t + end.t) / 2);
    if (!pointInRing(middle, cut)) continue;
    const walk = (from: typeof start, to: typeof end) => {
      const polygon = [from.point];
      for (let edge = from.edge; edge !== to.edge; ) {
        edge = (edge + 1) % cut.length;
        polygon.push(cut[edge]!);
      }
      polygon.push(to.point);
      return polygon;
    };
    const forward = walk(start, end);
    const reverse = walk(end, start);
    const forwardArea = Math.abs(signedArea(forward));
    const reverseArea = Math.abs(signedArea(reverse));
    if (Math.min(forwardArea, reverseArea) < 1) continue;
    const orientation = Math.sign(signedArea(cut));
    const forwardSide = orientation > 0 ? -1 : 1;
    return {
      path: [start.point, end.point],
      flaps: forwardSide === 1 ? { 1: forward, [-1]: reverse } : { 1: reverse, [-1]: forward },
      smallerSide: forwardArea <= reverseArea ? forwardSide : forwardSide === 1 ? -1 : 1,
      singleSpan: hits.length === 2,
    };
  }
}

export function sampleFoldLine(path: readonly ShirtPoint[], distanceMm = 18) {
  return path
    .slice(1)
    .flatMap((b, i) => {
      const a = path[i]!;
      const count = Math.max(1, Math.ceil(length(a, b) / distanceMm));
      return Array.from({ length: count }, (_, n) => mix(a, b, n / count));
    })
    .concat(path.at(-1)!);
}

export function savedClothFolds(
  fixture: ShirtFixture,
  marks: readonly PatternMark[] = fixture.authoredPatternMarks ?? [],
) {
  return marks.flatMap((mark): ClothFoldLine[] => {
    const fold = clothFoldSchema.safeParse(mark.clothFold);
    if (!fold.success) return [];
    const path = markPath(fixture, mark);
    return [{ id: mark.id, pieceId: mark.pieceId, path, fold: fold.data }];
  });
}

/** Coordinates stay on the original cloth chart. Each turn rotates the live
 * position around the already turned axis, while choosing the flap in material space. */
export function foldCloth(lines: readonly ClothFoldLine[], cut: readonly ShirtPoint[]) {
  const turns: {
    axis: FoldAxis;
    fold: ClothFold;
    segments: readonly { start: number; end: number; from: FoldPoint; to: FoldPoint }[];
  }[] = [];
  function around(point: FoldPoint, a: FoldPoint, b: FoldPoint, angle: number): FoldPoint {
    const scale = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (scale < 1e-8) return point;
    const x = (b[0] - a[0]) / scale,
      y = (b[1] - a[1]) / scale,
      z = (b[2] - a[2]) / scale;
    const u = point[0] - a[0],
      v = point[1] - a[1],
      w = point[2] - a[2];
    const c = Math.cos(angle),
      s = Math.sin(angle),
      d = (x * u + y * v + z * w) * (1 - c);
    return [
      a[0] + u * c + (y * w - z * v) * s + x * d,
      a[1] + v * c + (z * u - x * w) * s + y * d,
      a[2] + w * c + (x * v - y * u) * s + z * d,
    ];
  }
  function position(point: ShirtPoint, initial: FoldPoint = [point.x, point.y, 0]) {
    let output = initial;
    for (const { axis, fold, segments } of turns) {
      const [a, b] = axis.path;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const across = (point.y - a.y) * dx - (point.x - a.x) * dy;
      if (Math.abs(across) < 1e-5) continue;
      const flap = axis.flaps[fold.side];
      const moving = axis.singleSpan
        ? across * fold.side > 0
        : pointInRing(point, flap) || distanceToPolyline(point, flap, true) < 1e-5;
      if (!moving) continue;
      const lengthSquared = dx * dx + dy * dy;
      const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
      const polarity = fold.toward === 'outside' ? 1 : -1;
      const angle = ((fold.angle * Math.PI) / 180) * fold.side * polarity;
      const rotate = (segment: (typeof segments)[number]) =>
        around(output, segment.from, segment.to, angle);
      const found = segments.findIndex(({ end }) => t <= end);
      const index = found < 0 ? segments.length - 1 : found;
      const current = segments[index]!;
      let next = rotate(current);
      // A crease crossing an earlier turn has a kink in 3D. Use the local
      // hinge on each side and blend away from the crease to keep cloth joined.
      for (const neighborIndex of [index - 1, index + 1]) {
        const neighbor = segments[neighborIndex];
        if (!neighbor) continue;
        const joint = neighborIndex < index ? current.start : current.end;
        const blend = Math.min(
          (current.end - current.start) / 4,
          (neighbor.end - neighbor.start) / 4,
          Math.abs(across) / lengthSquared,
        );
        const q = Math.abs(t - joint) / blend;
        if (q >= 1) continue;
        const weight = (1 - q * q * (3 - 2 * q)) / 2;
        const alternate = rotate(neighbor);
        next = [
          next[0] + (alternate[0] - next[0]) * weight,
          next[1] + (alternate[1] - next[1]) * weight,
          next[2] + (alternate[2] - next[2]) * weight,
        ];
      }
      output = next;
    }
    return output;
  }
  for (const { path, fold } of lines) {
    const axis = resolveFoldAxis(path, cut);
    if (!axis) continue;
    const [a, b] = axis.path;
    const stops = [
      0,
      ...turns.flatMap((turn) => {
        const hit = foldAxisCrossing(axis.path, turn.axis.path);
        return hit ? [hit.t] : [];
      }),
      1,
    ]
      .sort((u, v) => u - v)
      .filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-6);
    const points = stops.map((t) => position(mix(a, b, t)));
    const segments = stops.slice(1).map((end, i) => ({
      start: stops[i]!,
      end,
      from: points[i]!,
      to: points[i + 1]!,
    }));
    turns.push({ axis, fold, segments });
  }
  return position;
}

type Vertex = [number, number];
type Edge = [number, number];
const edgeKey = ([a, b]: Edge) => (a < b ? a + ':' + b : b + ':' + a);
function segmentHit(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    vx = d[0] - c[0],
    vy = d[1] - c[1];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-8) return;
  const x = c[0] - a[0],
    y = c[1] - a[1];
  const t = (x * vy - y * vx) / det;
  const u = (x * uy - y * ux) / det;
  if (t >= -1e-8 && t <= 1 + 1e-8 && u >= -1e-8 && u <= 1 + 1e-8)
    return { point: [a[0] + t * ux, a[1] + t * uy] as Vertex, t, u };
}

function foldAxisCrossing(a: FoldAxis['path'], b: FoldAxis['path']) {
  const local = ({ x, y }: ShirtPoint): Vertex => [x, y];
  const hit = segmentHit(local(a[0]), local(a[1]), local(b[0]), local(b[1]));
  return hit && hit.t > 1e-6 && hit.t < 1 - 1e-6 && hit.u > 1e-6 && hit.u < 1 - 1e-6
    ? hit
    : undefined;
}

export function crossingFoldAxes(a: FoldAxis['path'], b: FoldAxis['path']) {
  return Boolean(foldAxisCrossing(a, b));
}

/** Recover the edges on an authored segment after other constraints subdivide it. */
export function splitClothEdge(flat: readonly Vertex[], [start, end]: Edge): Edge[] {
  const [ax, ay] = flat[start]!;
  const [bx, by] = flat[end]!;
  const x = bx - ax;
  const y = by - ay;
  const size = Math.hypot(x, y);
  if (size < 1e-6) return [];
  const nodes = flat
    .flatMap(([u, v], i) => {
      const t = ((u - ax) * x + (v - ay) * y) / (size * size);
      return t > 1e-8 && t < 1 - 1e-8 && Math.abs((v - ay) * x - (u - ax) * y) / size < 1e-6
        ? [{ i, t }]
        : [];
    })
    .sort((l, r) => l.t - r.t)
    .map(({ i }) => i);
  const chain = [start, ...nodes, end];
  return chain.slice(1).map((right, i) => [chain[i]!, right]);
}

/** Recover a constrained mesh with a vertex at every crossing. Existing vertex ids stay stable. */
export function insertClothCreases(
  flat: Vertex[],
  edges: Edge[],
  lines: readonly ClothFoldLine[],
  origin: ShirtPoint,
) {
  if (!lines.length) return [];
  const local = ({ x, y }: ShirtPoint): Vertex => [x - origin.x, y - origin.y];
  const nodeAt = (point: Vertex) => {
    const i = flat.findIndex(([x, y]) => Math.hypot(x - point[0], y - point[1]) < 1e-6);
    return i < 0 ? flat.push(point) - 1 : i;
  };
  const runs = lines.map(({ path }) => {
    const ids = sampleFoldLine(path).map((point) => nodeAt(local(point)));
    return ids.slice(1).map((end, index): Edge => [ids[index]!, end]);
  });
  const spans = runs.flat();
  const constrained = [...edges];
  for (const [a, b] of spans) {
    for (const [c, d] of constrained) {
      const hit = segmentHit(flat[a]!, flat[b]!, flat[c]!, flat[d]!);
      if (hit && hit.u > 1e-8 && hit.u < 1 - 1e-8) nodeAt(hit.point);
    }
    constrained.push([a, b]);
  }
  const split = (source: Edge[]) => [
    ...new Map(
      source.flatMap((edge) => splitClothEdge(flat, edge)).map((edge) => [edgeKey(edge), edge]),
    ).values(),
  ];
  edges.splice(0, edges.length, ...split(constrained));
  return runs.map(split);
}
