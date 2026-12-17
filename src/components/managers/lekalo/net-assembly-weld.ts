/** Display-only conformity at real sewn source spans. The native mesh is never edited. */
export type UV = readonly [number, number];
export type Edge = readonly [number, number];
export type Blend = Readonly<{ vertices: readonly number[]; weights: readonly number[] }>;
export type ChartVertex = Readonly<{
  panelId: string;
  flat: UV;
  /** Shared original carrier node for clipping fragments within one numeric endpoint. */
  nativeEndpoint?: number;
}>;
export type NativeSourceVertex = ChartVertex;
export type SourceRail = readonly number[] | Readonly<{ points: readonly UV[] }>;
export type AssemblySpanRails = Readonly<{ a: SourceRail; b: SourceRail }>;
export type AssemblySeam = Readonly<{
  id: string;
  operation: number;
  kind: 'assembly' | 'underarm' | 'button' | 'layer' | 'wrap' | 'zipper';
  pairs: readonly Edge[];
  /** Original source adjacency between pair ordinals, for curved subdivisions only. */
  rails?: Readonly<Record<number, AssemblySpanRails>>;
  chainMetrics?: Readonly<{ weightsM: readonly number[]; lengthsM?: readonly number[] }>;
}>;
export type WeldActivation =
  | Readonly<{ phase: 'placement' }>
  | Readonly<{ phase: 'native'; activeThroughOperation: number }>
  | Readonly<{ phase: 'done' }>;
export type WeldJoin = Readonly<{
  a: number;
  b: number;
  operation: number;
  seamId: string;
  underarm?: true;
}>;
export type WeldPlan = Readonly<{
  vertices: readonly ChartVertex[];
  baseVertexCount: number;
  generated: readonly Blend[];
  indices: Uint32Array;
  /** Ordinal of the original trimmed triangle for each output triangle. */
  parentTriangle: Uint32Array;
  joins: readonly WeldJoin[];
  transitions: readonly WeldTransition[];
  skipped: readonly Readonly<{ seamId: string; span?: number; reason: string }>[];
}>;

// Source coordinates are in metres. This is a face-placement numerical tolerance,
// never a distance threshold for snapping world cloth or choosing a nearby rail.
const EPS = 2e-7;
// Posed mesh slivers in the source clip can be parallel a few nanometres away.
// Only the true outline is admitted among those candidate boundaries.
const SEWING_LINE_EPS = 2e-11;
const ENDPOINT_COPY_EPS = 2e-10;
const ALPHA_EPS = 1e-8;
const near = (a: UV, b: UV) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= EPS;
const mix = (a: UV, b: UV, t: number): UV => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const distance = (a: UV, b: UV) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const edge = (a: number, b: number): Edge => (a < b ? [a, b] : [b, a]);
const key = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

type RailPart = Readonly<{
  edge: Edge;
  lo: number;
  hi: number;
  edgeAtLo: number;
  edgeAtHi: number;
}>;
type EdgeRef = Readonly<{ edge: Edge; t: number }>;
type Rail = Readonly<{ parts: readonly RailPart[]; knots: readonly number[] }>;
type WeldTransition = Readonly<{ vertex: number; a: number; b: number; t: number; weight: number }>;
type DraftJoin = Readonly<{
  span: number;
  a: EdgeRef;
  b: EdgeRef;
  operation: number;
  seamId: string;
  underarm?: true;
}>;

function projection(p: UV, a: UV, b: UV): { t: number; error: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const u = p[0] - a[0];
  const v = p[1] - a[1];
  const len = Math.hypot(dx, dy);
  return { t: (u * dx + v * dy) / (len * len), error: Math.abs(u * dy - v * dx) / len };
}

function at(part: RailPart, u: number): EdgeRef {
  const t = (u - part.lo) / (part.hi - part.lo);
  return {
    edge: part.edge,
    t: Math.max(0, Math.min(1, part.edgeAtLo + (part.edgeAtHi - part.edgeAtLo) * t)),
  };
}

function exactVertex(p: EdgeRef): number | undefined {
  if (p.t <= ALPHA_EPS) return p.edge[0];
  if (p.t >= 1 - ALPHA_EPS) return p.edge[1];
  return undefined;
}

function sameReference(a: EdgeRef, b: EdgeRef): boolean {
  const v = exactVertex(a);
  if (v !== undefined) return exactVertex(b) === v;
  return a.edge[0] === b.edge[0] && a.edge[1] === b.edge[1] && Math.abs(a.t - b.t) <= ALPHA_EPS;
}

function uniqueNumbers(values: number[]): number[] {
  values.sort((a, b) => a - b);
  return values.filter((x, i) => i === 0 || x - values[i - 1]! > ALPHA_EPS);
}

function boundaryByPanel(
  vertices: readonly ChartVertex[],
  indices: ArrayLike<number>,
): Map<string, Edge[]> {
  const seen = new Map<string, { edge: Edge; count: number }>();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    if (
      !vertices[a] ||
      !vertices[b] ||
      !vertices[c] ||
      a === b ||
      b === c ||
      c === a ||
      vertices[a]!.panelId !== vertices[b]!.panelId ||
      vertices[a]!.panelId !== vertices[c]!.panelId
    ) {
      throw new Error('A clipped triangle must have three distinct vertices on its actual panel.');
    }
    for (const [j, k] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const id = key(j, k);
      const old = seen.get(id);
      if (old) old.count++;
      else seen.set(id, { edge: edge(j, k), count: 1 });
    }
  }
  const panels = new Map<string, Edge[]>();
  for (const { edge: e, count } of seen.values()) {
    if (count !== 1) continue;
    const id = vertices[e[0]]!.panelId;
    const old = panels.get(id);
    if (old) old.push(e);
    else panels.set(id, [e]);
  }
  return panels;
}

/** Find a complete and uniquely supported boundary path on the exact source course. */
function rail(
  points: readonly UV[],
  boundary: readonly Edge[],
  verts: readonly ChartVertex[],
): Rail | undefined {
  const lengths = points.slice(1).map((b, i) => distance(points[i]!, b));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total) || total <= EPS || lengths.some((l) => l <= EPS)) return;
  const parts: RailPart[] = [];
  let walked = 0;
  for (const [i, length] of lengths.entries()) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const relevant: RailPart[] = [];
    const tolerance = EPS / length;
    for (const e of boundary) {
      const p = projection(verts[e[0]]!.flat, a, b);
      const q = projection(verts[e[1]]!.flat, a, b);
      if (
        p.error > SEWING_LINE_EPS ||
        q.error > SEWING_LINE_EPS ||
        Math.abs(q.t - p.t) <= ALPHA_EPS
      )
        continue;
      const lo = Math.max(0, Math.min(p.t, q.t));
      const hi = Math.min(1, Math.max(p.t, q.t));
      if (hi - lo <= ALPHA_EPS) continue;
      relevant.push({
        edge: e,
        lo: lo <= tolerance ? 0 : lo,
        hi: hi >= 1 - tolerance ? 1 : hi,
        edgeAtLo: Math.max(0, Math.min(1, (lo - p.t) / (q.t - p.t))),
        edgeAtHi: Math.max(0, Math.min(1, (hi - p.t) / (q.t - p.t))),
      });
    }
    relevant.sort((u, v) => u.lo - v.lo || u.hi - v.hi);
    if (!relevant.length || relevant[0]!.lo !== 0 || relevant[relevant.length - 1]!.hi !== 1)
      return;
    for (const p of relevant) {
      const global: RailPart = {
        ...p,
        lo: (walked + length * p.lo) / total,
        hi: (walked + length * p.hi) / total,
      };
      const prev = parts.at(-1);
      if (
        prev &&
        (Math.abs(prev.hi - global.lo) > EPS / total ||
          !sameReference(at(prev, prev.hi), at(global, global.lo)))
      )
        return;
      if (prev) {
        parts.push({ ...global, lo: prev.hi });
      } else {
        parts.push({ ...global, lo: 0 });
      }
    }
    walked += length;
  }
  return { parts, knots: [0, ...parts.map((p) => Math.min(1, p.hi)), 1] };
}

function onRail(course: Rail, t: number): EdgeRef {
  const part = course.parts.find((p) => p.hi + ALPHA_EPS >= t) ?? course.parts.at(-1)!;
  return at(part, t);
}

export function nominalSpans(
  count: number,
  metrics?: AssemblySeam['chainMetrics'],
): number[] | undefined {
  if (!metrics) return Array<number>(count - 1).fill(1);
  const { weightsM } = metrics;
  if (weightsM.length !== count || weightsM.some((w) => !Number.isFinite(w) || w < 0)) return;
  let previous = 0;
  const spans: number[] = [];
  for (const weight of weightsM.slice(0, -1)) {
    previous = 2 * weight - previous;
    if (previous < -1e-10) return;
    spans.push(Math.max(0, previous));
  }
  if (Math.abs(previous - 2 * weightsM.at(-1)!) > 1e-10) return;
  return spans;
}

function sourcePath(
  path: SourceRail,
  a: number,
  b: number,
  panel: string,
  native: readonly NativeSourceVertex[],
): readonly UV[] | undefined {
  if ('points' in path) {
    const points = path.points;
    if (
      points.length < 2 ||
      !points.every((p) => p.every(Number.isFinite)) ||
      !near(points[0]!, native[a]!.flat) ||
      !near(points.at(-1)!, native[b]!.flat)
    )
      return;
    return points;
  }
  const ids = path;
  if (
    ids.length < 2 ||
    new Set(ids).size !== ids.length ||
    ids[0] !== a ||
    ids.at(-1) !== b ||
    ids.some((id) => !native[id] || native[id]!.panelId !== panel)
  )
    return;
  return ids.map((id) => native[id]!.flat);
}

function blockedVertices(pairs: readonly Edge[]): Set<number> {
  const partners = new Map<number, Set<number>>();
  for (const [a, b] of pairs) {
    for (const [j, k] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = partners.get(j) ?? new Set<number>();
      list.add(k);
      partners.set(j, list);
    }
  }
  const blocked = new Set<number>();
  for (const [j, list] of partners) {
    if (list.size <= 1) continue;
    blocked.add(j);
    for (const k of list) blocked.add(k);
  }
  return blocked;
}

/**
 * Construct a conforming display topology from existing clipped boundary paths.
 * Supply only authorized assembly seams; absent curved source spans fail closed.
 */
export function planAssemblyWeld(
  base: readonly ChartVertex[],
  indices: ArrayLike<number>,
  native: readonly NativeSourceVertex[],
  seams: readonly AssemblySeam[],
): WeldPlan {
  if (indices.length % 3)
    throw new Error('The clipped index buffer must contain complete triangles.');
  for (const v of base) {
    if (!v.panelId || !v.flat.every(Number.isFinite))
      throw new Error('Invalid clipped chart vertex.');
  }
  const boundaries = boundaryByPanel(base, indices);
  const drafts: DraftJoin[] = [];
  const skipped: WeldPlan['skipped'][number][] = [];
  for (const seam of seams) {
    const { id, operation, pairs } = seam;
    const underarm = seam.kind === 'underarm';
    if (
      (!underarm && seam.kind !== 'assembly') ||
      !Number.isInteger(operation) ||
      operation <= 0 ||
      pairs.length < 2
    )
      continue;
    const [a0, b0] = pairs[0]!;
    const aPanel = native[a0]?.panelId;
    const bPanel = native[b0]?.panelId;
    if (
      !aPanel ||
      !bPanel ||
      (aPanel === bPanel) !== underarm ||
      pairs.some(([a, b]) => native[a]?.panelId !== aPanel || native[b]?.panelId !== bPanel)
    ) {
      skipped.push({
        seamId: id,
        reason: 'Seam endpoints do not stay on their authored source panels.',
      });
      continue;
    }
    const weights = nominalSpans(pairs.length, seam.chainMetrics);
    if (!weights) {
      skipped.push({ seamId: id, reason: 'Malformed original chain metrics.' });
      continue;
    }
    const blocked = blockedVertices(pairs);
    for (const [i, nominal] of weights.entries()) {
      const [a, b] = pairs[i]!;
      const [c, d] = pairs[i + 1]!;
      if (nominal <= 1e-10 || a === c || b === d) {
        // A pleat catch may have two real stations at one opposite seam point.
        // The zero arclength has no material span to weld, and its knots stay separate.
        skipped.push({ seamId: id, span: i, reason: 'Zero or repeated-endpoint span.' });
        continue;
      }
      const span = seam.rails?.[i];
      if (underarm && (!span || !('points' in span.a) || !('points' in span.b))) {
        skipped.push({
          seamId: id,
          span: i,
          reason: 'Same-panel underarm needs verified, disjoint authored source rails.',
        });
        continue;
      }
      const left = sourcePath(span?.a ?? [a, c], a, c, aPanel, native);
      const right = sourcePath(span?.b ?? [b, d], b, d, bPanel, native);
      const ar = left && rail(left, boundaries.get(aPanel) ?? [], base);
      const br = right && rail(right, boundaries.get(bPanel) ?? [], base);
      if (!ar || !br) {
        skipped.push({
          seamId: id,
          span: i,
          reason: 'A uniquely supported clipped source rail is missing.',
        });
        continue;
      }
      for (const t of uniqueNumbers([...ar.knots, ...br.knots])) {
        if (
          (t <= ALPHA_EPS && (blocked.has(a) || blocked.has(b))) ||
          (t >= 1 - ALPHA_EPS && (blocked.has(c) || blocked.has(d)))
        )
          continue;
        drafts.push({
          span: i,
          a: onRail(ar, t),
          b: onRail(br, t),
          operation,
          seamId: id,
          ...(underarm ? { underarm: true } : {}),
        });
      }
    }
  }
  const vertices = [...base];
  const generated: Blend[] = [];
  const splitEdges = new Map<string, { t: number; index: number }[]>();
  const emit = (
    panelId: string,
    weights: readonly number[],
    original: readonly number[],
    flat: UV,
  ) => {
    const index = vertices.length;
    vertices.push({ panelId, flat });
    generated.push({ vertices: original, weights });
    return index;
  };
  const indexFor = (p: EdgeRef) => {
    const old = exactVertex(p);
    if (old !== undefined) return old;
    const [a, b] = p.edge;
    const chartEdgeLength = distance(base[a]!.flat, base[b]!.flat);
    // Intern sub-nanometre duplicates on this already-authorized material edge.
    const duplicateKnotM = 1e-9;
    if (p.t * chartEdgeLength <= duplicateKnotM) return a;
    if ((1 - p.t) * chartEdgeLength <= duplicateKnotM) return b;
    const id = key(a, b);
    const list = splitEdges.get(id) ?? [];
    const existing = list.find((s) =>
      Math.abs(s.t - p.t) <= ALPHA_EPS || Math.abs(s.t - p.t) * chartEdgeLength <= duplicateKnotM,
    );
    if (existing) return existing.index;
    const index = emit(
      base[a]!.panelId,
      [1 - p.t, p.t],
      [a, b],
      mix(base[a]!.flat, base[b]!.flat, p.t),
    );
    list.push({ t: p.t, index });
    splitEdges.set(id, list);
    return index;
  };
  const joins: WeldJoin[] = [];
  const sewnEdges: Edge[] = [];
  const seen = new Set<string>();
  let previous: { draft: DraftJoin; a: number; b: number } | undefined;
  for (const d of drafts) {
    const a = indexFor(d.a);
    const b = indexFor(d.b);
    if (previous?.draft.seamId === d.seamId && d.span - previous.draft.span <= 1) {
      if (previous.a !== a) sewnEdges.push(edge(previous.a, a));
      if (previous.b !== b) sewnEdges.push(edge(previous.b, b));
    }
    previous = { draft: d, a, b };
    const k = `${d.operation}:${key(a, b)}`;
    if (a === b || seen.has(k)) continue;
    seen.add(k);
    joins.push({
      a,
      b,
      operation: d.operation,
      seamId: d.seamId,
      ...(d.underarm ? { underarm: true } : {}),
    });
  }
  for (const list of splitEdges.values()) list.sort((a, b) => a.t - b.t);
  const result: number[] = [];
  const parent: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const outline: number[] = [];
    for (const [j, a] of tri.entries()) {
      const b = tri[(j + 1) % 3]!;
      const extras = splitEdges.get(key(a, b));
      outline.push(a);
      if (extras) outline.push(...(a < b ? extras : [...extras].reverse()).map((p) => p.index));
    }
    if (outline.length === 3) {
      result.push(...tri);
      parent.push(i / 3);
      continue;
    }
    // A centroid fan keeps every new boundary point in a nondegenerate face,
    // including multiple collinear splits on two or three edges of this triangle.
    const u = tri.reduce((sum, j) => sum + base[j]!.flat[0], 0) / 3;
    const v = tri.reduce((sum, j) => sum + base[j]!.flat[1], 0) / 3;
    const center = emit(base[tri[0]!]!.panelId, [1 / 3, 1 / 3, 1 / 3], tri, [u, v]);
    for (const [j, a] of outline.entries()) {
      result.push(center, a, outline[(j + 1) % outline.length]!);
      parent.push(i / 3);
    }
  }
  return {
    vertices,
    baseVertexCount: base.length,
    generated,
    indices: Uint32Array.from(result),
    parentTriangle: Uint32Array.from(parent),
    joins,
    transitions: weldTransitions(vertices, sewnEdges),
    skipped,
  };
}

// Feather the displacement of a sewn edge into its own material chart. A
// clipped triangle can be microns wide, so moving just its edge can invert it.
function weldTransitions(vertices: readonly ChartVertex[], edges: readonly Edge[]): WeldTransition[] {
  if (!edges.length) return [];
  const widthM = 0.018;
  const cell = (value: number) => Math.floor(value / widthM);
  const cellKey = (panel: string, x: number, y: number) => `${panel}:${x}:${y}`;
  const buckets = new Map<string, Edge[]>();
  const seen = new Set<string>();
  for (const [a, b] of edges) {
    const id = key(a, b);
    if (seen.has(id)) continue;
    seen.add(id);
    const { flat: [x0, y0], panelId } = vertices[a]!;
    const { flat: [x1, y1] } = vertices[b]!;
    if (Math.hypot(x1 - x0, y1 - y0) <= EPS) continue;
    for (let x = cell(Math.min(x0, x1) - widthM); x <= cell(Math.max(x0, x1) + widthM); x++) {
      for (let y = cell(Math.min(y0, y1) - widthM); y <= cell(Math.max(y0, y1) + widthM); y++) {
        const bucket = cellKey(panelId, x, y);
        const list = buckets.get(bucket);
        if (list) list.push([a, b]);
        else buckets.set(bucket, [[a, b]]);
      }
    }
  }
  const transitions: WeldTransition[] = [];
  for (const [vertex, { panelId, flat }] of vertices.entries()) {
    const candidates = buckets.get(cellKey(panelId, cell(flat[0]), cell(flat[1])));
    if (!candidates) continue;
    let closest = widthM;
    let transition: WeldTransition | undefined;
    for (const [a, b] of candidates) {
      if (a === vertex || b === vertex) continue;
      const start = vertices[a]!.flat;
      const end = vertices[b]!.flat;
      const t = Math.max(0, Math.min(1, projection(flat, start, end).t));
      const d = distance(flat, mix(start, end, t));
      if (d >= closest) continue;
      closest = d;
      const u = d / widthM;
      transition = { vertex, a, b, t, weight: 1 - u * u * (3 - 2 * u) };
    }
    if (transition) transitions.push(transition);
  }
  return transitions;
}

function active(operation: number, a: WeldActivation): boolean {
  return a.phase === 'done' || (a.phase === 'native' && operation <= a.activeThroughOperation);
}

function normalise(buffer: Float64Array, i: number): void {
  const k = i * 3;
  const len = Math.hypot(buffer[k]!, buffer[k + 1]!, buffer[k + 2]!);
  if (!len) return;
  for (let j = 0; j < 3; j++) buffer[k + j] = buffer[k + j]! / len;
}

// A short seam segment can still push a tiny nearby face past its original
// orientation. Relax the free chart vertices of those faces with the stitch
// path fixed. This is only a correction of the displayed surface.
function limitFoldovers(
  triangles: Uint32Array,
  world: Float32Array,
  original: Float32Array,
  fixed: Uint8Array,
  transitions: readonly WeldTransition[],
) {
  type Vector = [number, number, number];
  const cross = (a: Vector, b: Vector): Vector =>
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const difference = (values: Float32Array, a: number, b: number): Vector =>
    [values[a * 3]! - values[b * 3]!, values[a * 3 + 1]! - values[b * 3 + 1]!, values[a * 3 + 2]! - values[b * 3 + 2]!];
  const near = new Uint8Array(fixed.length);
  for (const { vertex, a, b } of transitions) if (fixed[a] && fixed[b]) near[vertex] = 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < triangles.length; i += 3) {
      const corners = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!] as const;
      const [a, b, c] = corners;
      if (!corners.some((vertex) => near[vertex] && !fixed[vertex])) continue;
      const rest = cross(difference(original, b, a), difference(original, c, a));
      const size = Math.hypot(...rest);
      if (size <= 1e-10) continue;
      const normal: Vector = [rest[0] / size, rest[1] / size, rest[2] / size];
      const posed = cross(difference(world, b, a), difference(world, c, a));
      const signedArea = normal.reduce((sum, component, axis) => sum + component * posed[axis]!, 0);
      if (signedArea >= 0.1 * size) continue;
      const changes = corners.flatMap((vertex, j) => {
        if (fixed[vertex] || !near[vertex]) return [];
        const opposite = difference(world, corners[(j + 2) % 3]!, corners[(j + 1) % 3]!);
        return [{ vertex, rate: cross(normal, opposite) }];
      });
      const magnitude = changes.reduce((sum, { rate }) => sum + rate.reduce((n, r) => n + r * r, 0), 0);
      if (magnitude <= 1e-12) continue;
      const scale = (0.1 * size - signedArea) / magnitude;
      for (const { vertex, rate } of changes) {
        const capped = Math.min(scale, 0.0007 / Math.max(1e-12, Math.hypot(...rate)));
        for (let axis = 0; axis < 3; axis++) {
          const index = vertex * 3 + axis;
          world[index] = world[index]! + capped * rate[axis]!;
        }
      }
    }
  }
}

/** Update only render positions and normals. Distinct chart copies keep their UV identity. */
export function renderAssemblyWeld(
  plan: WeldPlan,
  baseWorld: ArrayLike<number>,
  activation: WeldActivation,
  frozenPanels?: ReadonlyMap<string, Float32Array>,
) {
  if (baseWorld.length !== plan.baseVertexCount * 3)
    throw new Error('A display position is required for every clipped base vertex.');
  if (
    activation.phase === 'native' &&
    (!Number.isInteger(activation.activeThroughOperation) || activation.activeThroughOperation < 0)
  ) {
    throw new Error('Weld activation must name an observed native Assembly Order operation.');
  }
  const n = plan.vertices.length;
  const world = new Float32Array(n * 3);
  world.set(baseWorld);
  for (const [k, g] of plan.generated.entries()) {
    const i = (plan.baseVertexCount + k) * 3;
    for (let j = 0; j < 3; j++)
      world[i + j] = g.vertices.reduce((s, v, t) => s + baseWorld[v * 3 + j]! * g.weights[t]!, 0);
  }
  const locked = frozenPanels?.size ? new Uint8Array(n) : undefined;
  if (locked) {
    for (const [i, { panelId }] of plan.vertices.entries()) {
      const snapshot = frozenPanels?.get(panelId);
      if (!snapshot || snapshot.length !== world.length) continue;
      locked[i] = 1;
      for (let axis = 0; axis < 3; axis++) world[i * 3 + axis] = snapshot[i * 3 + axis]!;
    }
  }
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) {
      root[i] = root[root[i]!]!;
      i = root[i]!;
    }
    return i;
  };
  const touched = new Set<number>();
  const underarms = new Set<string>();
  for (const j of plan.joins) {
    if (!active(j.operation, activation)) continue;
    if (j.underarm) underarms.add(key(j.a, j.b));
    touched.add(j.a);
    touched.add(j.b);
    const a = find(j.a);
    const b = find(j.b);
    root[Math.max(a, b)] = Math.min(a, b);
  }
  const candidates = new Map<number, number[]>();
  for (const i of touched) {
    const id = find(i);
    const old = candidates.get(id);
    if (old) old.push(i);
    else candidates.set(id, [i]);
  }
  const groups: number[][] = [];
  const feather = activation.phase === 'done' && plan.transitions.length
    ? { fixed: locked?.slice() ?? new Uint8Array(n), deltas: new Float32Array(n * 3), original: world.slice() }
    : undefined;
  let samePanelConflictGroups = 0;
  for (const ids of candidates.values()) {
    const byPanel = new Map<string, number[]>();
    for (const id of ids) {
      const panel = plan.vertices[id]!.panelId;
      const copies = byPanel.get(panel) ?? [];
      copies.push(id);
      byPanel.set(panel, copies);
    }
    // Only a direct, authorized underarm join may make two same-chart points conform.
    if (
      [...byPanel.values()].some((copies) => {
        if (copies.length < 2) return false;
        const source = plan.vertices[copies[0]!]!;
        const sameNativeEndpoint =
          source.nativeEndpoint !== undefined &&
          copies.every((id) => {
            const copy = plan.vertices[id]!;
            return (
              copy.nativeEndpoint === source.nativeEndpoint &&
              distance(copy.flat, source.flat) <= ENDPOINT_COPY_EPS
            );
          });
        return (
          !sameNativeEndpoint &&
          (copies.length !== 2 || !underarms.has(key(copies[0]!, copies[1]!)))
        );
      })
    ) {
      samePanelConflictGroups++;
      continue;
    }
    groups.push(ids);
    if (feather) for (const i of ids) feather.fixed[i] = 1;
    const anchors = locked ? ids.filter((id) => locked[id]) : [];
    const source = anchors.length ? anchors : ids;
    for (let j = 0; j < 3; j++) {
      const value = source.reduce((s, i) => s + world[i * 3 + j]!, 0) / source.length;
      for (const i of ids) {
        if (locked?.[i]) continue;
        const index = i * 3 + j;
        if (feather) feather.deltas[index] = value - world[index]!;
        world[index] = value;
      }
    }
  }
  if (feather) {
    for (const { vertex, a, b, t, weight } of plan.transitions) {
      if (feather.fixed[vertex] || !feather.fixed[a] || !feather.fixed[b]) continue;
      for (let axis = 0; axis < 3; axis++) {
        const index = vertex * 3 + axis;
        const delta = (1 - t) * feather.deltas[a * 3 + axis]! + t * feather.deltas[b * 3 + axis]!;
        world[index] = world[index]! + delta * weight;
      }
    }
    limitFoldovers(plan.indices, world, feather.original, feather.fixed, plan.transitions);
  }
  const normals = new Float64Array(n * 3);
  for (let i = 0; i < plan.indices.length; i += 3) {
    const a = 3 * plan.indices[i]!;
    const b = 3 * plan.indices[i + 1]!;
    const c = 3 * plan.indices[i + 2]!;
    const ux = world[b]! - world[a]!;
    const uy = world[b + 1]! - world[a + 1]!;
    const uz = world[b + 2]! - world[a + 2]!;
    const vx = world[c]! - world[a]!;
    const vy = world[c + 1]! - world[a + 1]!;
    const vz = world[c + 2]! - world[a + 2]!;
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      normals[k] = normals[k]! + x;
      normals[k + 1] = normals[k + 1]! + y;
      normals[k + 2] = normals[k + 2]! + z;
    }
  }
  for (const group of groups) {
    const total = [0, 0, 0];
    let magnitude = 0;
    for (const i of group) {
      const j = i * 3;
      total[0] = total[0]! + normals[j]!;
      total[1] = total[1]! + normals[j + 1]!;
      total[2] = total[2]! + normals[j + 2]!;
      magnitude += Math.hypot(normals[j]!, normals[j + 1]!, normals[j + 2]!);
    }
    // Back-to-back charts can physically have cancelling normals at a sewn edge.
    if (Math.hypot(...total) > magnitude * 1e-8) {
      for (const i of group) normals.set(total, 3 * i);
    }
  }
  for (let i = 0; i < n; i++) normalise(normals, i);
  return {
    positions: world,
    normals: Float32Array.from(normals),
    weldedGroups: groups.length,
    samePanelConflictGroups,
  };
}
