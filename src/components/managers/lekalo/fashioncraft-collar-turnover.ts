import type { FashionCraftInput } from './fashioncraft-input';

type Vec2 = readonly [number, number];
type Vertex = FashionCraftInput['vertices'][number];
type Panel = FashionCraftInput['panels'][number];
type Roll = {
  panel: Panel;
  guide: readonly Vec2[];
};

const plyGapM = 0.0065;
const turnRadiusM = 0.0012;
const miterLengthM = 0.038;
const leafDropM = 0.006;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
const dot = ([ax, ay]: Vec2, [bx, by]: Vec2) => ax * bx + ay * by;
const wedge = ([ax, ay]: Vec2, [bx, by]: Vec2) => ax * by - ay * bx;
const subtract = ([ax, ay]: Vec2, [bx, by]: Vec2): Vec2 => [ax - bx, ay - by];
const add = ([ax, ay]: Vec2, [bx, by]: Vec2): Vec2 => [ax + bx, ay + by];
const scale = ([x, y]: Vec2, amount: number): Vec2 => [x * amount, y * amount];
const mix = (a: Vec2, b: Vec2, amount: number) => add(a, scale(subtract(b, a), amount));
const ground = ({ world: [x, , z] }: Vertex): Vec2 => [x, z];
const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
const edgeKey = (a: number, b: number) => `${Math.min(a, b)},${Math.max(a, b)}`;

function guideHeight(guide: readonly Vec2[], x: number) {
  const firstAbove = guide.findIndex(([column]) => column > x);
  const upper = firstAbove < 0 ? guide.length - 1 : Math.max(1, firstAbove);
  const [x0, y0] = guide[upper - 1]!;
  const [x1, y1] = guide[upper]!;
  return y0 + (y1 - y0) * clamp01((x - x0) / (x1 - x0));
}

function rimSegments(stations: readonly number[], original: FashionCraftInput['vertices']) {
  let traveled = 0;
  return stations.slice(1).map((b, index) => {
    const a = stations[index]!;
    const start = original[a]!.flat;
    const direction = subtract(original[b]!.flat, start);
    const length = Math.hypot(...direction);
    if (length <= 1e-8) throw new Error('Collar turnover needs distinct sewing stations.');
    const segment = { a, b, start, direction, length, arc: traveled };
    traveled += length;
    return segment;
  });
}

function collectMiterStations(segments: ReturnType<typeof rimSegments>) {
  const end = segments.at(-1)!;
  const corners = [0, end.arc + end.length];
  for (let i = 1; i < segments.length; i++) {
    const a = segments[i - 1]!.direction;
    const b = segments[i]!.direction;
    if (Math.abs(Math.atan2(wedge(a, b), dot(a, b))) > (50 * Math.PI) / 180) {
      corners.push(segments[i]!.arc);
    }
  }
  return corners;
}

function nearestSewingStation(q: Vec2, segments: ReturnType<typeof rimSegments>) {
  const project = (segment: (typeof segments)[number]) => {
    const delta = subtract(q, segment.start);
    const t = clamp01(dot(delta, segment.direction) / segment.length ** 2);
    const foot = add(segment.start, scale(segment.direction, t));
    const distance = Math.hypot(...subtract(q, foot));
    return {
      t,
      foot,
      distance,
      arc: segment.arc + t * segment.length,
      outside: wedge(segment.direction, delta) < 0,
      segment,
    };
  };
  return segments.slice(1).reduce((nearest, segment) => {
    const candidate = project(segment);
    return candidate.distance < nearest.distance ? candidate : nearest;
  }, project(segments[0]!));
}

export function stageAuthoredCollarTurnover(
  scene: FashionCraftInput,
  original: FashionCraftInput['vertices'],
  [shell, facing]: readonly [Roll, Roll],
) {
  const join = scene.seams.find(
    ({ pairs }) =>
      pairs.length >= 8 && pairs.every(([a, b]) => owns(shell.panel, a) && owns(facing.panel, b)),
  );
  if (!join) return { vertices: original, creases: [], rim: undefined };

  const protectedStations = new Set(scene.seams.flatMap(({ pairs }) => pairs.flat()));
  const vertices = [...original];
  const creases: Vec2[] = [];
  const top = original[join.pairs[0]![0]]!.world[1] + leafDropM;

  for (const [layer, { panel, guide }] of [shell, facing].entries()) {
    const stations = join.pairs.map((pair) => pair[layer]!);
    const segments = rimSegments(stations, original);
    const corners = collectMiterStations(segments);
    const layerHeight = top - layer * plyGapM;
    const towardPly = layer === 0 ? -1 : 1;
    const heightAt = ([x, y]: Vec2) =>
      layerHeight - leafDropM * smooth((y - guideHeight(guide, x) - 0.016) / 0.036);

    for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
      const vertex = original[i]!;
      const {
        flat,
        world: [x, , z],
      } = vertex;
      vertices[i] = { ...vertex, world: [x, heightAt(flat), z] };
      const next = nearestSewingStation(flat, segments);
      const { outside, distance, arc, foot, t, segment } = next;
      if (!outside || protectedStations.has(i) || distance <= 1e-5 || distance >= 0.018) {
        continue;
      }

      // Each rim consumes at most twice its radius from the inter-ply gap. Taper
      // the return before both acute miters so adjoining wings do not overlap.
      const fromCorner = Math.min(...corners.map((corner) => Math.abs(arc - corner)));
      const taper = smooth((fromCorner - 0.009) / (miterLengthM - 0.009));
      const turn = Math.min(Math.PI, distance / turnRadiusM);
      const continuation = Math.max(0, distance - Math.PI * turnRadiusM);
      const returned = turnRadiusM * Math.sin(turn) - continuation;
      const ratio = 1 + (returned / distance - 1) * taper;
      const mapped = mix(foot, flat, ratio);

      const a = ground(original[segment.a]!);
      const b = ground(original[segment.b]!);
      const worldFoot = mix(a, b, t);
      const edge = subtract(b, a);
      const tangent = scale(edge, 1 / Math.hypot(...edge));
      const delta = subtract([x, z], worldFoot);
      const along = scale(tangent, dot(tangent, delta));
      const transverse = subtract(delta, along);
      const [nextX, nextZ] = add(worldFoot, add(along, scale(transverse, ratio)));
      const depth = turnRadiusM * (1 - Math.cos(turn)) * taper;
      vertices[i] = { ...vertex, world: [nextX, heightAt(mapped) + towardPly * depth, nextZ] };
    }

    const incidentFaces = new Map<string, number>();
    for (const [a, b, c] of scene.triangles) {
      if (!owns(panel, a)) continue;
      for (const key of [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]) {
        incidentFaces.set(key, (incidentFaces.get(key) ?? 0) + 1);
      }
    }
    for (const { a, b } of segments) {
      if (incidentFaces.get(edgeKey(a, b)) === 2) {
        creases.push(a < b ? [a, b] : [b, a]);
      }
    }
  }
  return { vertices, creases, rim: join.pairs };
}
