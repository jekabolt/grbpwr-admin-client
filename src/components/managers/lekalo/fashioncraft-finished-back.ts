import cdt2d, { type Cdt2dEdge, type Cdt2dPoint } from 'cdt2d';
import type { SewingStation } from './authored-yoke';
import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { AuthoredYokeRoles, planAuthoredYoke } from './fashioncraft-authored-yoke';
import { prepareFinishedReturn, reflectFold, type FoldGuide } from './fashioncraft-finished-return';
import { remapFashionCraftZipRails, type FashionCraftInput } from './fashioncraft-input';
import type { ShirtPoint } from './fixture';

type Vec2 = readonly [number, number];
type Triple = readonly [number, number, number];
type Panel = FashionCraftInput['panels'][number];
type MaterialPoint = FashionCraftInput['vertices'][number];
type Phase = 0 | 1 | 2;
type SourceSample = { flat: Vec2; oldId?: number; clipped?: true };
type Support = FashionCraftAttachment & { gap?: number };
type Joint = Readonly<{
  id: string;
  a: FashionCraftAttachment;
  b: FashionCraftAttachment;
  retainContact?: true;
}>;
export type FashionCraftFinishedScene = FashionCraftInput &
  Readonly<{
    closures: readonly Joint[];
    facingTacks: readonly Joint[];
    layerTacks: readonly (Joint & { afterOperation?: number })[];
  }>;
type Pattern = NonNullable<NonNullable<ReturnType<typeof planAuthoredYoke>>['finishedPattern']>;
type Scene = FashionCraftFinishedScene;

export type FashionCraftArtworkFold = Readonly<{
  pieceId: string;
  axis: FoldGuide;
  leftSourceTransform: readonly [number, number, number, number, number, number];
}>;

export type FashionCraftLateCloth = Readonly<{
  baseVertexCount: number;
  baseTriangleCount: number;
  placements: readonly Readonly<{
    host: FashionCraftAttachment;
    normalOffsetM: number;
    phase: Phase;
  }>[];
  returnRows: readonly Readonly<{
    first: number;
    turn: number;
    roots: readonly [number, number];
    acrossM: readonly number[];
    fraction: number;
  }>[];
  creaseEdges: readonly Vec2[];
  anchors: readonly (FashionCraftAttachment & Readonly<{ patch: number; stiffness: number }>)[];
  seamStiffness: Readonly<Record<number, number>>;
}>;

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const chart = ({ x, y }: ShirtPoint): Vec2 => [x * 0.001, y * 0.001];
const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
const owner = (scene: FashionCraftInput, vertex: number) =>
  scene.panels.find((panel) => owns(panel, vertex))!;

function clip(rim: readonly SourceSample[], side: (point: Vec2) => number) {
  const clipped: SourceSample[] = [];
  for (const [index, a] of rim.entries()) {
    const b = rim[(index + 1) % rim.length]!;
    const start = side(a.flat);
    const end = side(b.flat);
    if (start >= 0) clipped.push(a);
    if (start * end >= 0) continue;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 40; ++i) {
      const t = (low + high) / 2;
      if (start * side(lerp(a.flat, b.flat, t)) >= 0) low = t;
      else high = t;
    }
    clipped.push({ flat: lerp(a.flat, b.flat, (low + high) / 2), clipped: true });
  }
  const split = clipped.findIndex(
    (point, i) => point.clipped && clipped[(i + 1) % clipped.length]!.clipped,
  );
  if (split < 0 || clipped.filter(({ clipped }) => clipped).length !== 2)
    throw new Error('The saved sewing run does not cut one allowance from the panel.');
  return [...clipped.slice(split + 1), ...clipped.slice(0, split + 1)].map(({ flat, oldId }) => ({
    flat,
    oldId,
  }));
}

function rimNodes(faces: readonly Triple[]) {
  const edges = new Map<string, { a: number; b: number; count: number }>();
  const neighbors = new Map<number, number[]>();
  for (const [a, b, c] of faces) {
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = `${Math.min(u, v)}:${Math.max(u, v)}`;
      const edge = edges.get(key);
      if (edge) edge.count++;
      else edges.set(key, { a: u, b: v, count: 1 });
    }
  }
  for (const { a, b, count } of edges.values()) {
    if (count !== 1) continue;
    neighbors.set(a, [...(neighbors.get(a) ?? []), b]);
    neighbors.set(b, [...(neighbors.get(b) ?? []), a]);
  }
  if (!neighbors.size || [...neighbors.values()].some((nodes) => nodes.length !== 2))
    throw new Error('The finished back requires a single cut boundary.');
  const rim = [neighbors.keys().next().value!];
  while (rim.length <= neighbors.size) {
    const next = neighbors.get(rim.at(-1)!)!.find((node) => node !== rim.at(-2))!;
    if (next === rim[0]) break;
    rim.push(next);
  }
  if (rim.length !== neighbors.size)
    throw new Error('The finished back cut has a second boundary.');
  return rim;
}

export { sourceAt as locateFashionCraftMaterialSupport, blend as interpolateFashionCraftMaterial };

function sourceAt(panel: Panel, input: FashionCraftInput) {
  const faces = input.triangles.filter(([a]) => owns(panel, a));
  return (point: Vec2): Support => {
    let best: Support | undefined;
    for (const vertices of faces) {
      const [a, b, c] = vertices.map((index) => input.vertices[index]!.flat) as [Vec2, Vec2, Vec2];
      const u = sub(b, a),
        v = sub(c, a),
        p = sub(point, a);
      const area = cross(u, v);
      if (Math.abs(area) < 1e-14) continue;
      const wb = cross(p, v) / area,
        wc = cross(u, p) / area,
        wa = 1 - wb - wc;
      if (Math.min(wa, wb, wc) > -1e-7) {
        const a = Math.max(0, wa),
          b = Math.max(0, wb),
          c = Math.max(0, wc);
        const sum = a + b + c;
        return { vertices, weights: [a / sum, b / sum, c / sum] };
      }
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        const a = input.vertices[vertices[i]!]!.flat,
          b = input.vertices[vertices[j]!]!.flat;
        const span = sub(b, a);
        const length2 = dot(span, span);
        if (length2 < 1e-14) continue;
        const t = Math.max(0, Math.min(1, dot(sub(point, a), span) / length2));
        const gap = dist(point, lerp(a, b, t));
        if (gap >= (best?.gap ?? Infinity)) continue;
        const weights: [number, number, number] = [0, 0, 0];
        weights[i] = 1 - t;
        weights[j] = t;
        best = { vertices, weights, gap };
      }
    }
    if (!best) throw new Error(`The cloth panel ${panel.id} has no support for the sewn back.`);
    return best;
  };
}

function blend<K extends 'flat' | 'world'>(
  input: FashionCraftInput,
  { vertices, weights }: FashionCraftAttachment,
  key: K,
): MaterialPoint[K] {
  return input.vertices[vertices[0]]![key].map((_, axis) =>
    vertices.reduce(
      (sum, vertex, corner) => sum + input.vertices[vertex]![key][axis]! * weights[corner]!,
      0,
    ),
  ) as unknown as MaterialPoint[K];
}

function sewingHeight(guide: readonly Vec2[], x: number) {
  const above = guide.findIndex(([u]) => u > x);
  const index = Math.max(0, above < 0 ? guide.length - 2 : above - 1);
  const [a, b] = [guide[index]!, guide[index + 1]!];
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
}

function closestOnRun(point: Vec2, run: readonly Vec2[]) {
  let nearest: { root: Vec2; gap: number; along: number; side: number } | undefined;
  let offset = 0;
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!,
      b = run[i]!,
      d = sub(b, a);
    const length = Math.hypot(...d);
    if (length < 1e-8) continue;
    const delta = sub(point, a);
    const t = Math.max(0, Math.min(1, dot(delta, d) / (length * length)));
    const root = lerp(a, b, t);
    const gap = dist(point, root);
    if (!nearest || gap < nearest.gap) {
      nearest = { root, gap, along: offset + t * length, side: cross(d, delta) / length };
    }
    offset += length;
  }
  return nearest && { ...nearest, length: offset };
}

function prepareAllowanceRun(
  points: readonly SourceSample[],
  chain: readonly number[],
  foot?: Vec2,
) {
  const chart = chain.map((node) => points[node]!.flat);
  const center = points.reduce(
    (sum, { flat }): Vec2 => [sum[0] + flat[0] / points.length, sum[1] + flat[1] / points.length],
    [0, 0] as Vec2,
  );
  const inside = Math.sign(closestOnRun(center, chart)!.side);
  const constraints = chain.slice(1).flatMap((b, i) => {
    const a = chain[i]!;
    const run = [points[a]!.flat, points[b]!.flat];
    const through = points.flatMap(({ flat }, node) => {
      if (node === a || node === b) return [];
      const hit = closestOnRun(flat, run)!;
      if (hit.gap > 1e-7 || hit.along <= 1e-7 || hit.along >= hit.length - 1e-7) return [];
      return [{ node, along: hit.along }];
    });
    const nodes = [a, ...through.sort((x, y) => x.along - y.along).map(({ node }) => node), b];
    return nodes.slice(1).map((next, j): Cdt2dEdge => [nodes[j]!, next]);
  });
  return {
    constraints,
    fold(point: Vec2) {
      const hit = closestOnRun(point, chart)!;
      if (hit.side * inside >= 0 || hit.gap < 1e-7 || hit.gap > 0.016) return;
      const taper = Math.min(
        1,
        hit.along / 0.025,
        (hit.length - hit.along) / 0.025,
        foot ? dist(hit.root, foot) / 0.02 : Infinity,
      );
      const radians = (160 * Math.PI * taper) / 180;
      return {
        flat: lerp(hit.root, point, Math.cos(radians)),
        inward: Math.sin(radians) * hit.gap,
      };
    },
  };
}

function prepareSideAllowance(
  input: Scene,
  panel: Panel,
  points: readonly SourceSample[],
  boundary: readonly SourceSample[],
  local: ReadonlyMap<number, number>,
) {
  const cut = [...boundary.map(({ flat }) => flat), boundary[0]!.flat];
  return input.seams.flatMap(({ operation, pairs }) => {
    if (operation !== 10 && operation !== 20) return [];
    const stations = pairs.flatMap((pair) => {
      const source = pair.find((i) => owns(panel, i));
      const index = source === undefined ? undefined : local.get(source);
      return index === undefined ? [] : [index];
    });
    const chain = stations.filter((node, i) => node !== stations[i - 1]);
    if (chain.length < 3) return [];
    const chart = chain.map((node) => points[node]!.flat);
    const interior = chart.filter((point) => (closestOnRun(point, cut)?.gap ?? 0) > 0.003);
    if (interior.length <= chart.length * 0.75) return [];
    return [prepareAllowanceRun(points, chain)];
  });
}

function remapStitches(input: Scene, remap: Map<number, number>) {
  const index = (i: number) => {
    const node = remap.get(i);
    if (node === undefined) throw new Error('The fitted back lost a sewing station.');
    return node;
  };
  return input.seams.map((seam) => {
    const pairs: Vec2[] = [];
    const weightsM: number[] = [];
    for (const [i, [a, b]] of seam.pairs.entries()) {
      const pair = [index(a), index(b)] as const;
      const weight = seam.chainMetrics?.weightsM[i] ?? 0;
      if (pair[0] === pairs.at(-1)?.[0] && pair[1] === pairs.at(-1)?.[1]) {
        weightsM[weightsM.length - 1]! += weight;
      } else {
        pairs.push(pair);
        weightsM.push(weight);
      }
    }
    return {
      ...seam,
      pairs,
      ...(seam.chainMetrics && { chainMetrics: { ...seam.chainMetrics, weightsM } }),
    };
  });
}

function prepareFoldedShell(
  input: Scene,
  flatPose: FashionCraftInput,
  roles: AuthoredYokeRoles,
  pattern: Pattern,
  outer: FoldGuide,
  inner: FoldGuide,
  rawBackHem: readonly ShirtPoint[],
) {
  const yokeJoin = input.seams.find(({ id }) => id === pattern.joinId)!;
  const facingJoin = input.seams.find(({ id }) => id === pattern.facingId)!;
  const touched = new Set([roles.back, roles.facing]);
  const foldLeft = (p: Vec2) => reflectFold(reflectFold(p, inner), outer);
  const land: FoldGuide = [outer[0], reflectFold(outer[1], inner)];
  const xAtY = ([foot, top]: FoldGuide, y: number) =>
    foot[0] + (top[0] - foot[0]) * ((y - foot[1]) / (top[1] - foot[1]));
  const isLeft = ([x, y]: Vec2) => x < xAtY(land, y);
  const isRight = ([x, y]: Vec2) => x >= xAtY(outer, y);
  const toFolded = (p: Vec2) => (isLeft(p) ? foldLeft(p) : p);
  const sourceAtIndex = (i: number): SourceSample => ({ oldId: i, flat: input.vertices[i]!.flat });
  const retainedStations = new Set([
    ...input.seams.flatMap(({ pairs }) => pairs.flat()),
    ...(input.cords ?? []).flatMap(({ vertices }) => vertices),
  ]);
  const zipperStations = new Set(input.zipperRails?.flatMap(({ pairs }) => pairs.flat()));
  const retainedPins = new Set(input.options?.pinnedVertices);
  for (const node of retainedPins) retainedStations.add(node);
  const vertices: MaterialPoint[] = [],
    triangles: Triple[] = [],
    panels: Panel[] = [];
  const backAllowanceCreases: Vec2[] = [];
  const sideAllowanceCreases: Vec2[] = [];
  const remap = new Map<number, number>();
  for (const panel of input.panels) {
    const { id, vertexStart, vertexCount } = panel;
    const start = vertices.length;
    const faces = input.triangles.filter(([a]) => owns(panel, a));
    const ids = Array.from({ length: vertexCount }, (_, i) => vertexStart + i);
    if (!touched.has(id)) {
      for (const i of ids) {
        remap.set(i, vertices.length);
        vertices.push(input.vertices[i]!);
      }
      triangles.push(
        ...faces.map(([a, b, c]): Triple => [remap.get(a)!, remap.get(b)!, remap.get(c)!]),
      );
      panels.push({ ...panel, vertexStart: start });
      continue;
    }
    const lower = id === roles.back;
    const joinSide = pattern.joinBackSide,
      facingSide = pattern.facingBackingSide;
    const joined = (seam: typeof yokeJoin, side: number) => seam.pairs.map((pair) => pair[side]!);
    const seamIds = [
      ...new Set(lower ? joined(yokeJoin, joinSide) : joined(facingJoin, facingSide)),
    ];
    if (seamIds.some((i) => !owns(panel, i)))
      throw new Error('The yoke seam uses a different panel.');
    let rim: SourceSample[] = rimNodes(faces).map(sourceAtIndex);
    if (lower) {
      const left = clip(rim, ([x, y]) => xAtY(land, y) - x).map((point) => ({
        ...point,
        flat: foldLeft(point.flat),
      }));
      const right = clip(rim, ([x, y]) => x - xAtY(outer, y));
      const connection = () =>
        dist(left.at(-1)!.flat, right[0]!.flat) + dist(left[0]!.flat, right.at(-1)!.flat);
      const direct = connection();
      right.reverse();
      if (connection() > direct) right.reverse();
      rim = [...left, ...right].filter(
        (point, i, all) => dist(point.flat, all[(i + 1) % all.length]!.flat) > 0.00014,
      );
    }
    const rows = seamIds
      .map((id) => {
        const point = sourceAtIndex(id);
        return lower ? { ...point, flat: toFolded(point.flat) } : point;
      })
      .toSorted((a, b) => a.flat[0] - b.flat[0]);
    const unique: SourceSample[] = [];
    const aliases = new Map<number, number>();
    for (const row of rows) {
      const coincident = unique.find(
        (point) => dist(point.flat, row.flat) < (lower ? 0.0003 : 0.00005),
      );
      if (coincident) aliases.set(row.oldId!, coincident.oldId!);
      else unique.push(row);
    }
    if (lower) {
      const root = unique.find((point) => Math.abs(point.flat[0] - outer[1][0]) < 0.00031);
      if (root) root.flat = outer[1];
    }
    const guide = unique.map(({ flat }) => flat).toSorted((a, b) => a[0] - b[0]);
    const side = ([x, y]: Vec2) => (y - sewingHeight(guide, x)) * (lower ? -1 : 1);
    const clean = clip(rim, side);
    const from = clean[0]!.flat[0],
      to = clean.at(-1)!.flat[0];
    const ordered = unique.toSorted((a, b) => (a.flat[0] - b.flat[0]) * Math.sign(from - to));
    const boundary = [
      ...clean,
      ...ordered.filter(
        ({ flat: [x] }) => x > Math.min(from, to) + 1e-6 && x < Math.max(from, to) - 1e-6,
      ),
    ];
    const points = [...boundary];
    const edges: Cdt2dEdge[] = boundary.map((_, i) => [i, (i + 1) % boundary.length]);
    const local = new Map(
      boundary.flatMap(({ oldId }, i) => (oldId === undefined ? [] : [[oldId, i] as const])),
    );
    const pinned = [...new Set([...retainedStations, ...zipperStations])].filter((i) => owns(panel, i));
    const nearest = (point: Vec2) =>
      points.reduce(
        (best, other, i) => (dist(point, other.flat) < dist(point, points[best]!.flat) ? i : best),
        0,
      );
    function inside([x, y]: Vec2) {
      let result = false;
      for (const [i, j] of edges) {
        const [ax, ay] = points[i]!.flat,
          [bx, by] = points[j]!.flat;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) result = !result;
      }
      return result;
    }
    for (const i of [...pinned, ...ids]) {
      if (local.has(i) || aliases.has(i)) continue;
      const point = sourceAtIndex(i);
      const keep = retainedStations.has(i);
      const zipper = zipperStations.has(i);
      if (lower) {
        // Keep the small taper at the shared hem foot. Higher up the guide
        // stations belong to the separate return and would bias the shell mesh.
        const [x, y] = point.flat;
        const fraction = (y - outer[0][1]) / (outer[1][1] - outer[0][1]);
        if (!keep && fraction > 0.15 && Math.abs(x - xAtY(outer, y)) < 1e-8) continue;
        if (!isLeft(point.flat) && !isRight(point.flat)) {
          if (keep) local.set(i, nearest(point.flat));
          continue;
        }
        point.flat = toFolded(point.flat);
      }
      if (side(point.flat) < 1e-6 || !inside(point.flat)) {
        if (keep || zipper) {
          const index = nearest(point.flat);
          const gap = dist(point.flat, points[index]!.flat);
          if (keep && gap > 0.04)
            throw new Error(`A stitch on ${id} moved outside the folded fabric.`);
          if (keep || gap <= 0.00015) local.set(i, index);
        }
        continue;
      }
      const close = points.findIndex(
        (other) => dist(point.flat, other.flat) < (keep || zipper ? 0.00015 : 0.0025),
      );
      if (close >= 0) {
        if (keep || zipper) local.set(i, close);
        continue;
      }
      local.set(i, points.length);
      points.push(point);
    }
    for (const [i, j] of aliases) {
      const node = local.get(j);
      if (node === undefined) throw new Error('The outer pleat notches do not meet on the yoke.');
      local.set(i, node);
    }
    for (const [i, j] of local) remap.set(i, j + start);
    const bottomNodes = lower
      ? rawBackHem.map((authored) => {
          const raw = chart(authored);
          const folded = dist(raw, outer[0]) < 0.0007 ? outer[0] : toFolded(raw);
          const previous = nearest(folded);
          if (dist(points[previous]!.flat, folded) < 0.000035) return previous;
          if (!inside(folded)) throw new Error('The declared back hem left the physical cut.');
          return points.push({ flat: folded }) - 1;
        })
      : [];
    const sides = lower ? prepareSideAllowance(input, panel, points, boundary, local) : [];
    if (bottomNodes.length) {
      const unique = bottomNodes.filter((node, i) => i === 0 || node !== bottomNodes[i - 1]);
      sides.push(prepareAllowanceRun(points, unique, outer[0]));
    }
    const sideEdges = sides.flatMap(({ constraints }) => constraints);
    const used = new Set<number>();
    const shellFaceStart = triangles.length;
    for (const face of cdt2d(
      points.map(({ flat }) => [...flat] as Cdt2dPoint),
      [...edges, ...sideEdges],
      { exterior: sideEdges.length > 0 },
    )) {
      const [a, b, c] = face.map((i) => points[i]!.flat) as [Vec2, Vec2, Vec2];
      const area = cross(sub(b, a), sub(c, a));
      if (Math.abs(area) < 1e-12) continue;
      if (sides.length && !inside([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3])) continue;
      const [i, j, k] = face;
      face.forEach((node) => used.add(node));
      triangles.push(
        area > 0 ? [i + start, j + start, k + start] : [i + start, k + start, j + start],
      );
    }
    if (used.size !== points.length)
      throw new Error(`The cloth mesh on ${id} has unused vertices.`);
    const place = sourceAt(flatPose.panels.find((panel) => panel.id === id)!, flatPose);
    for (const { flat } of points) {
      const foldedPoint = sides
        .flatMap(({ fold }) => fold(flat) ?? [])
        .sort((a, b) => b.inward - a.inward)[0];
      const support = place(foldedPoint?.flat ?? flat);
      if ((support.gap ?? 0) > 0.018)
        throw new Error(`The folded chart moved outside the placement of ${id}.`);
      const world = blend(flatPose, support, 'world');
      if (!foldedPoint) {
        vertices.push({ flat, world });
        continue;
      }
      const [ia, ib, ic] = support.vertices;
      const a = flatPose.vertices[ia]!.world;
      const b = flatPose.vertices[ib]!.world;
      const c = flatPose.vertices[ic]!.world;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const normal = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const length = Math.hypot(...normal);
      vertices.push({
        flat,
        world: world.map(
          (point, axis) => point - (normal[axis]! * foldedPoint.inward) / length,
        ) as unknown as Triple,
      });
    }
    if (lower) {
      const key = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)].join(':');
      const incidents = new Map<string, number>();
      for (const [a, b, c] of triangles.slice(shellFaceStart)) {
        for (const edge of [key(a, b), key(b, c), key(c, a)])
          incidents.set(edge, (incidents.get(edge) ?? 0) + 1);
      }
      for (const [a, b] of sideEdges) {
        if (incidents.get(key(a + start, b + start)) === 2)
          sideAllowanceCreases.push([a + start, b + start]);
      }
      for (const [wingIndex, wing] of pattern.plan.wings.entries()) {
        const toChart = (flat: Vec2) => (wingIndex === 0 ? foldLeft(flat) : flat);
        const rows = wing.map(({ back: { sewing, cut } }) => {
          const sewingFlat = toChart(chart(sewing));
          const corridor = [...local.values()].find(
            (i) => dist(points[i]!.flat, sewingFlat) < 0.00032,
          );
          if (corridor === undefined) return;
          const rawCut = chart(cut),
            rawRoot = chart(sewing);
          const flat = toChart(rawCut);
          const seed = toChart(lerp(rawRoot, rawCut, -0.93));
          const [x, y, z] = blend(flatPose, place(seed), 'world');
          return {
            root: start + corridor,
            flat,
            world: [x, y, z + 0.0035 + 0.0015 * wingIndex] as Triple,
          };
        });
        const tipByRoot = new Map<number, number>();
        const tipFor = (p: NonNullable<(typeof rows)[number]>) => {
          const have = tipByRoot.get(p.root);
          if (have !== undefined) return have;
          const length = vertices.length;
          vertices.push({ flat: p.flat, world: p.world });
          tipByRoot.set(p.root, length);
          return length;
        };
        for (let i = 1; i < rows.length; i++) {
          const a = rows[i - 1],
            b = rows[i];
          if (!a || !b || incidents.get(key(a.root, b.root)) !== 1) continue;
          if (
            dist(vertices[a.root]!.flat, a.flat) < 0.001 ||
            dist(vertices[b.root]!.flat, b.flat) < 0.001
          )
            continue;
          const i0 = tipFor(a),
            i1 = tipFor(b);
          for (const [i, j, k] of [
            [a.root, i0, i1],
            [a.root, i1, b.root],
          ] as const) {
            const fa = vertices[i]!.flat,
              fb = vertices[j]!.flat,
              fc = vertices[k]!.flat;
            triangles.push(cross(sub(fb, fa), sub(fc, fa)) > 0 ? [i, j, k] : [i, k, j]);
          }
          backAllowanceCreases.push([a.root, b.root]);
          incidents.set(key(a.root, b.root), 2);
        }
      }
    }
    panels.push({ ...panel, vertexStart: start, vertexCount: vertices.length - start });
  }

  const mesh = { ...input, vertices, triangles, panels };
  const embeddings = new Map(
    panels
      .filter(({ id }) => touched.has(id))
      .map((panel) => [panel.id, sourceAt(panel, mesh)] as const),
  );
  const attach = (old: FashionCraftAttachment): FashionCraftAttachment => {
    const { id } = owner(input, old.vertices[0]);
    const locate = embeddings.get(id);
    if (!locate) {
      const [a, b, c] = old.vertices;
      return { ...old, vertices: [remap.get(a)!, remap.get(b)!, remap.get(c)!] };
    }
    const flat = blend(input, old, 'flat');
    const { gap, vertices, weights } = locate(id === roles.back ? toFolded(flat) : flat);
    if ((gap ?? 0) > 0.004) throw new Error(`An existing layer stitch moved off the hem of ${id}.`);
    return { vertices, weights };
  };
  const joints = <T extends Joint>(items: readonly T[]): T[] =>
    items.map((item) => ({ ...item, a: attach(item.a), b: attach(item.b) }));
  const remainingCreases = input.options?.hemCreases?.flatMap(([a, b]): Vec2[] => {
    if (touched.has(owner(input, a).id)) return [];
    return [[remap.get(a)!, remap.get(b)!]];
  });
  const edgeKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const shellPress = new Set(
    input.options?.pressedAllowanceCreases?.map(([a, b]) => edgeKey(a, b)),
  );
  const pressedAllowanceCreases = [
    ...(input.options?.hemCreases?.flatMap(([a, b]): Vec2[] =>
      owner(input, a).id === roles.yoke ||
      (shellPress.has(edgeKey(a, b)) && !touched.has(owner(input, a).id))
        ? [[remap.get(a)!, remap.get(b)!]]
        : [],
    ) ?? []),
    ...backAllowanceCreases,
  ];
  const unalteredOperations = Object.fromEntries(
    Object.entries(input.options?.sewingFramesByOperation ?? {}).filter(
      ([operation]) =>
        Number(operation) !== yokeJoin.operation && Number(operation) !== facingJoin.operation,
    ),
  );
  const shell: Scene = {
    ...mesh,
    seams: remapStitches(input, remap),
    zipperRails: remapFashionCraftZipRails(input.zipperRails, (vertex) => remap.get(vertex)),
    reinforcementZones: input.reinforcementZones?.filter(({ pieceId }) => !touched.has(pieceId)),
    cords: input.cords?.map(({ vertices: [a, b], restM }) => ({
      vertices: [remap.get(a)!, remap.get(b)!] as Vec2, restM,
    })).filter(({ vertices }) => vertices[0] !== vertices[1]),
    closures: joints(input.closures),
    facingTacks: joints(input.facingTacks),
    layerTacks: joints(input.layerTacks),
    options: {
      ...input.options,
      sewingFramesByOperation: unalteredOperations,
      hemCreases: [...(remainingCreases ?? []), ...backAllowanceCreases, ...sideAllowanceCreases],
      pressedAllowanceCreases,
      pinnedVertices: [...retainedPins].map((node) => remap.get(node)!),
      fabricFoldCreases: input.options?.fabricFoldCreases?.map((crease) => ({
        ...crease,
        edge: [remap.get(crease.edge[0])!, remap.get(crease.edge[1])!],
        fixedVertex: remap.get(crease.fixedVertex)!,
      })),
    },
  };
  return {
    shell,
    foldLeft,
    attach,
    yokeOperation: yokeJoin.operation,
    facingOperation: facingJoin.operation,
  };
}

export function prepareFinishedAuthoredBack(
  input: Scene,
  flatPose: FashionCraftInput,
  roles: AuthoredYokeRoles,
  pattern: Pattern,
  rawBackHem: readonly ShirtPoint[] = [],
) {
  const outer = pattern.outer.map(chart) as unknown as FoldGuide;
  const inner = pattern.inner.map(chart) as unknown as FoldGuide;
  const { shell, foldLeft, attach, yokeOperation, facingOperation } = prepareFoldedShell(
    input,
    flatPose,
    roles,
    pattern,
    outer,
    inner,
    rawBackHem,
  );
  const vertices = [...shell.vertices],
    triangles = [...shell.triangles],
    panels = [...shell.panels];
  const placements: FashionCraftLateCloth['placements'][number][] = [];
  const anchors: FashionCraftLateCloth['anchors'][number][] = [];

  function appendPanel(
    id: string,
    sourcePieceId: string,
    phase: Phase,
    points: readonly {
      sourceFlat: Vec2;
      host: FashionCraftAttachment;
      normalOffsetM: number;
      stiffness?: number;
    }[],
    faces: readonly Triple[],
  ) {
    const start = vertices.length;
    for (const [i, { sourceFlat, host, normalOffsetM, stiffness }] of points.entries()) {
      vertices.push({
        flat: sourceFlat,
        world: [sourceFlat[0], sourceFlat[1] + 4 + panels.length, 0],
      });
      placements.push({ host, normalOffsetM, phase });
      if (stiffness !== undefined) anchors.push({ patch: start + i, ...host, stiffness });
    }
    triangles.push(...faces.map(([a, b, c]): Triple => [a + start, b + start, c + start]));
    panels.push({ id, sourcePieceId, vertexStart: start, vertexCount: points.length });
    return start;
  }

  const pleat = prepareFinishedReturn(shell, roles.back, outer, inner);
  const root = new Set([...pleat.outerRoot, ...pleat.innerRoot, pleat.turn[0]!]);
  const top = new Set(pleat.top);
  const turnStart = appendPanel(
    `${roles.back}-knife-turn`,
    roles.back,
    0,
    pleat.vertices.map((point, i) => ({
      ...point,
      normalOffsetM: 0.0045 + 0.0035 * (point.role === 'turn' ? 1.5 : point.depthLevel),
      stiffness: top.has(i) ? 2600 : root.has(i) ? 1800 : undefined,
    })),
    pleat.triangles,
  );

  const returnRows = pleat.turn.map((turn, index) => {
    const first = index === 0 ? 0 : pleat.turn[index - 1]! + 1;
    const roots = [pleat.outerRoot[index]!, pleat.innerRoot[index]!] as const;
    const center = (pleat.vertices[roots[0]]!.flat[0] + pleat.vertices[roots[1]]!.flat[0]) / 2;
    return {
      first: first + turnStart,
      turn: turn + turnStart,
      roots: [roots[0] + turnStart, roots[1] + turnStart] as const,
      acrossM: pleat.vertices.slice(first, turn + 1).map(({ flat: [x] }) => x - center),
      fraction: pleat.vertices[turn]!.t,
    };
  });

  const inverse = (p: Vec2) => reflectFold(reflectFold(p, outer), inner);
  const [cx, cy] = inverse([0, 0]);
  const [xx, xy] = inverse([1, 0]);
  const [yx, yy] = inverse([0, 1]);
  const artworkFold: FashionCraftArtworkFold = {
    pieceId: roles.back,
    axis: outer,
    leftSourceTransform: [xx - cx, yx - cx, cx, xy - cy, yy - cy, cy],
  };
  const lateCloth: FashionCraftLateCloth = {
    baseTriangleCount: shell.triangles.length,
    baseVertexCount: shell.vertices.length,
    placements,
    returnRows,
    creaseEdges: pleat.turn
      .slice(1)
      .map((vertex, i) => [turnStart + pleat.turn[i]!, turnStart + vertex]),
    anchors,
    seamStiffness: { [yokeOperation]: 175000, [facingOperation]: 145000 },
  };
  return {
    scene: { ...shell, vertices, triangles, panels, artworkFold, lateCloth },
    remapAttachment: attach,
  };
}
