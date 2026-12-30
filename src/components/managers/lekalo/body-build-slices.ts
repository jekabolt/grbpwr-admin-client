import type { MeasurementSurfaceMeshV1 } from 'lib/cloth/body/measurement-watertight-surface-v1';

export type BodyZone = 'waist' | 'chest' | 'legs' | 'arms' | 'head';
export type Flat = readonly [x: number, z: number];

/** Points around one slab: the front half, then the back half, split at the sides. */
export const SLAB_POINTS = 37;
const HALF = (SLAB_POINTS - 1) / 2;
/** Slabs from the floor to the crown; fewer when the view is too small to tell them apart. */
export const MOST_ROWS = 104;
/** Loops shorter than this are fingertips and the like. */
const SHORTEST_LOOP_M = 0.06;

export type Slab = Readonly<{
  row: number;
  y: number;
  thickness: number;
  zone: BodyZone;
  /** -1 for the body's right, 1 for its left. */
  side: number;
  points: readonly Flat[];
  normals: readonly Flat[];
  center: Flat;
  /** Where the slab stands inside its zone, 0 where the zone starts to fill. */
  order: number;
}>;

/** Fractions of the body's height where one zone ends and the next starts. */
const LEGS_END = 0.453;
const WAIST_END = 0.661;
const CHEST_END = 0.867;
const ARMS_START = 0.444;
const ARMS_BEYOND = 0.111;

export function zoneOfPoint(x: number, y: number, height: number): BodyZone {
  if (Math.abs(x) > ARMS_BEYOND * height && y > ARMS_START * height) return 'arms';
  if (y < LEGS_END * height) return 'legs';
  if (y < WAIST_END * height) return 'waist';
  return y < CHEST_END * height ? 'chest' : 'head';
}

/** Cuts a closed mesh by level planes; every plane yields its closed loops. */
function cut(mesh: MeasurementSurfaceMeshV1, levels: readonly number[]): Flat[][][] {
  const { positions, indices } = mesh;
  const count = positions.length / 3;
  const step = levels[1]! - levels[0]!;
  const segments = levels.map((): [number, number][] => []);
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!] as const;
    const heights = corners.map((v) => positions[v * 3 + 1]!);
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    const first = Math.max(0, Math.ceil((low - levels[0]!) / step));
    for (let k = first; k < levels.length && levels[k]! < high; k++) {
      const level = levels[k]!;
      const crossed: number[] = [];
      for (let q = 0; q < 3; q++) {
        const a = corners[q]!;
        const b = corners[(q + 1) % 3]!;
        if (heights[q]! < level !== heights[(q + 1) % 3]! < level)
          crossed.push(a < b ? a * count + b : b * count + a);
      }
      if (crossed.length === 2) segments[k]!.push([crossed[0]!, crossed[1]!]);
    }
  }
  return segments.map((pairs, k) => {
    const next = new Map<number, number[]>();
    const join = (a: number, b: number) => {
      const known = next.get(a);
      if (known) known.push(b);
      else next.set(a, [b]);
    };
    for (const [a, b] of pairs) {
      join(a, b);
      join(b, a);
    }
    const seen = new Set<number>();
    const loops: Flat[][] = [];
    for (const start of next.keys()) {
      const loop: Flat[] = [];
      let edge: number | undefined = start;
      while (edge !== undefined && !seen.has(edge)) {
        seen.add(edge);
        const a = Math.floor(edge / count) * 3;
        const b = (edge % count) * 3;
        const ratio = (levels[k]! - positions[a + 1]!) / (positions[b + 1]! - positions[a + 1]!);
        loop.push([
          positions[a]! + (positions[b]! - positions[a]!) * ratio,
          positions[a + 2]! + (positions[b + 2]! - positions[a + 2]!) * ratio,
        ]);
        edge = next.get(edge)!.find((candidate) => !seen.has(candidate));
      }
      if (loop.length > 5) loops.push(loop);
    }
    return loops;
  });
}

const distance = (a: Flat, b: Flat) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const perimeter = (loop: readonly Flat[]) =>
  loop.reduce((sum, point, i) => sum + distance(point, loop[(i + 1) % loop.length]!), 0);
const mean = (points: readonly Flat[]): Flat => [
  points.reduce((sum, [x]) => sum + x, 0) / points.length,
  points.reduce((sum, [, z]) => sum + z, 0) / points.length,
];

/** The same number of points on every slab, so one shape can move into another. */
function evenly(points: readonly Flat[]): Flat[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1]! + distance(points[i]!, points[i - 1]!));
  const total = lengths[lengths.length - 1]!;
  let next = 1;
  return Array.from({ length: HALF + 1 }, (_, i) => {
    const at = (total * i) / HALF;
    while (next < points.length - 1 && lengths[next]! < at) next++;
    const ratio = (at - lengths[next - 1]!) / (lengths[next]! - lengths[next - 1]! || 1);
    const a = points[next - 1]!;
    const b = points[next]!;
    return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
  });
}

function outline(loop: readonly Flat[]): Flat[] {
  let left = 0;
  let right = 0;
  loop.forEach(([x], i) => {
    if (x > loop[left]![0]) left = i;
    if (x < loop[right]![0]) right = i;
  });
  const walk = (from: number, to: number) => {
    const points: Flat[] = [];
    for (let i = from; ; i = (i + 1) % loop.length) {
      points.push(loop[i]!);
      if (i === to) return points;
    }
  };
  const one = walk(left, right);
  const other = walk(right, left).reverse();
  const [front, back] = mean(one)[1] >= mean(other)[1] ? [one, other] : [other, one];
  return [...evenly(front), ...evenly(back).reverse().slice(1)];
}

function normalsOf(points: readonly Flat[], center: Flat): Flat[] {
  const last = points.length - 1;
  const normals = points.map((_, i): Flat => {
    const a = points[(i - 1 + last) % last]!;
    const b = points[(i + 1) % last]!;
    const x = b[1] - a[1];
    const z = a[0] - b[0];
    const length = Math.hypot(x, z) || 1;
    return [x / length, z / length];
  });
  const outward = normals.reduce(
    (sum, [x, z], i) => sum + x * (points[i]![0] - center[0]) + z * (points[i]![1] - center[1]),
    0,
  );
  return outward < 0 ? normals.map(([x, z]): Flat => [-x, -z]) : normals;
}

/** Legs and arms fill away from the torso, the torso and the head fill upwards. */
const fillsDown = (zone: BodyZone) => zone === 'legs' || zone === 'arms';

export function bodyHeightOf({ positions }: MeasurementSurfaceMeshV1) {
  let height = 0;
  for (let i = 1; i < positions.length; i += 3) height = Math.max(height, positions[i]!);
  return height;
}

export function sliceBody(
  mesh: MeasurementSurfaceMeshV1,
  rows: number = MOST_ROWS,
): readonly Slab[] {
  const height = bodyHeightOf(mesh);
  const thickness = height / rows;
  const levels = Array.from({ length: rows }, (_, row) => thickness * (row + 0.5) + 1e-5);
  const slabs = cut(mesh, levels).flatMap((loops, row) =>
    loops
      .filter((loop) => perimeter(loop) > SHORTEST_LOOP_M)
      .map((loop) => {
        const points = outline(loop);
        const center = mean(points);
        const y = levels[row]!;
        return {
          row,
          y,
          thickness,
          zone: zoneOfPoint(center[0], y, height),
          side: Math.sign(center[0]),
          points,
          normals: normalsOf(points, center),
          center,
        };
      })
      .sort((a, b) => a.center[0] - b.center[0]),
  );
  const spans = new Map<BodyZone, [number, number]>();
  for (const { zone, y } of slabs) {
    const span = spans.get(zone) ?? [y, y];
    spans.set(zone, [Math.min(span[0], y), Math.max(span[1], y)]);
  }
  return slabs.map((slab) => {
    const [low, high] = spans.get(slab.zone)!;
    const up = (slab.y - low) / (high - low || 1);
    return { ...slab, order: fillsDown(slab.zone) ? 1 - up : up };
  });
}

/** The slab of an earlier body that takes the place of this one, when both cut the same limbs. */
export function sameSlab(slabs: readonly Slab[]) {
  const rows = new Map<number, Slab[]>();
  for (const slab of slabs) rows.set(slab.row, [...(rows.get(slab.row) ?? []), slab]);
  return (slab: Slab, among: readonly Slab[]) => {
    const row = rows.get(slab.row);
    const own = among.filter((other) => other.row === slab.row);
    return row?.length === own.length ? row[own.indexOf(slab)] : undefined;
  };
}

export type StandingPiece = Readonly<{
  /** Extent on the finished body, in metres. */
  low: number;
  high: number;
  x: number;
  behind: boolean;
}>;

const ZONE_ENDS = [
  ['legs', 0, LEGS_END],
  ['waist', LEGS_END, WAIST_END],
  ['chest', WAIST_END, 1],
] as const;
/** The waist is measured first, the chest second, the legs come after them. */
const BUILT_IN_ORDER: readonly BodyZone[] = ['waist', 'chest', 'legs'];
const TOUCHES = 0.2;

/**
 * The part of the body a piece waits for. A front waits for everything it covers; a back comes
 * with the first part it touches, so the board starts to empty while the body is still open.
 */
export function zoneOfPiece({ low, high, x, behind }: StandingPiece, height: number): BodyZone {
  if (Math.abs(x) > ARMS_BEYOND * height && (low + high) / 2 > ARMS_START * height) return 'arms';
  const tall = high - low || 1;
  const touched = ZONE_ENDS.flatMap(([zone, from, to]) => {
    const shared = Math.min(high, to * height) - Math.max(low, from * height);
    return shared / tall >= TOUCHES ? [zone as BodyZone] : [];
  }).sort((a, b) => BUILT_IN_ORDER.indexOf(a) - BUILT_IN_ORDER.indexOf(b));
  return (behind ? touched[0] : touched[touched.length - 1]) ?? zoneOfPoint(0, low, height);
}
