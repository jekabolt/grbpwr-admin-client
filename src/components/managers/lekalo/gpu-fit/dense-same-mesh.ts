// ?pack=5k after an edit of the pattern: the dense shirt of the last Play keeps its mesh, so the
// panels nobody touched keep their vertices (and their seated place) byte for byte. Each changed
// panel moves onto its new cut:
//   - a border vertex keeps its share of the cut's length between the same two corners, so it
//     stays on the new cut;
//   - a seam station keeps its share of its sewing line, inside the panel or on its cut; a station on
//     the cut is a fixed point of the cut too, and the cut between keeps its shares from there;
//   - a button or tack the build put on a vertex of its own takes that vertex where the new pattern
//     puts it;
//   - every other vertex follows by the harmonic blend of those moves;
//   - its place in the starting layout is read off the new coarse scene under its new flat point.
// A seam keeps its stations; their weights are scaled to the new sewing lengths.
// When the pattern changed more than its cut, the answer is a reason, and the caller builds the dense
// shirt anew. When only the mesh of a changed panel spoils (a triangle turns over, an edge grows
// too long), the answer also carries the moved shirt: the caller remeshes those panels in place.
// A moved shirt whose edges grew a quarter or more is good, and it also says which panels a
// remesh would refine.
// Only + − × ÷ and square roots: node and the browser write the same bytes.

type Flat = readonly [number, number];
type World = readonly [number, number, number];
type Vertex = Readonly<{ flat: Flat; world: World }>;
type Panel = Readonly<{
  id: string;
  vertexStart: number;
  vertexCount: number;
  [field: string]: unknown;
}>;
type Seam = Readonly<{ pairs: readonly (readonly [number, number])[]; [field: string]: unknown }>;
type Side = Readonly<{ vertices: readonly number[]; weights: readonly number[] }>;
type Join = Readonly<{ id?: string; a: Side; b: Side; [field: string]: unknown }>;

export type DenseMeshScene = Readonly<{
  vertices: readonly Vertex[];
  triangles: readonly (readonly [number, number, number])[];
  panels: readonly Panel[];
  seams: readonly Seam[];
  closures?: readonly Join[];
  facingTacks?: readonly Join[];
  layerTacks?: readonly Join[];
  [field: string]: unknown;
}>;

export type SameMeshEdit =
  | Readonly<{
      ok: true;
      scene: DenseMeshScene;
      /** panels moved onto their new cut */
      changed: readonly string[];
      /** the longest edge of a changed panel against its length before */
      longestStretch: number;
      /** the farthest border vertex of a changed panel from the new cut, mm */
      offCutMm: number;
      /** the changed panels to refine, when an edge of theirs grew past REFINE_FROM */
      refine?: RemeshCandidate;
    }>
  | Readonly<{
      ok: false;
      reason: string;
      /** the moved shirt when only the mesh of its changed panels spoiled, for a local remesh */
      candidate?: RemeshCandidate;
    }>;

export type RemeshCandidate = Readonly<{
  scene: DenseMeshScene;
  /** the panels to remesh */
  changed: readonly string[];
  /** the remesh splits edges longer than this, mm (3..100): see usualEdgeMm */
  edgeMm: number;
}>;

/** The fields that hold vertex numbers or the mesh; every other field comes from the new pattern. */
const MESH_FIELDS = new Set([
  'vertices',
  'triangles',
  'panels',
  'seams',
  'closures',
  'facingTacks',
  'layerTacks',
  'meshAudit',
]);
const JOINS = ['closures', 'facingTacks', 'layerTacks'] as const;
/** A border vertex of the dense shirt lies on its coarse cut (it is cut from it). */
export const ON_CUT_M = 0.00005;
/** cos 35°: a sharper turn of the cut is a corner the edit has to keep. */
const CORNER_COS = 0.8191520442889918;
const STRETCH_MAX = 1.5;
/** an edge grown this much is kept, and a remesh splits it */
const REFINE_FROM = 1.25;
/** over-relaxation of the Gauss–Seidel sweeps; they stop when no point moves this far more */
const SOR = 1.7;
const SETTLED_M = 1e-9;
const SWEEPS_MAX = 20000;
/** a button, tack or facing point may drift this far from where the new pattern puts it */
const JOIN_DRIFT_M = 0.001;

class Refused extends Error {}
const refuse = (reason: string): never => {
  throw new Refused(reason);
};

export function denseSameMeshEdit(
  oldCoarse: DenseMeshScene,
  newCoarse: DenseMeshScene,
  oldDense: DenseMeshScene,
): SameMeshEdit {
  try {
    return edit(oldCoarse, newCoarse, oldDense);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.message };
    throw error;
  }
}

function edit(
  oldCoarse: DenseMeshScene,
  newCoarse: DenseMeshScene,
  oldDense: DenseMeshScene,
): SameMeshEdit {
  sameStructure(oldCoarse, newCoarse, oldDense);
  const changed = oldCoarse.panels
    .map((panel, index) => ({ panel, index }))
    .filter(({ panel, index }) =>
      panelChanged(oldCoarse, newCoarse, panel, newCoarse.panels[index]!),
    );
  const vertices = oldDense.vertices.slice();
  let longestStretch = 1;
  let offCut = 0;
  let spoiled: string | undefined;
  const movedSeams = new Set<number>();
  for (const { panel, index } of changed) {
    const moved = movePanel(oldCoarse, newCoarse, oldDense, index);
    for (const seam of moved.movedSeams) movedSeams.add(seam);
    for (const [vertex, flat] of moved.flat) vertices[vertex] = { ...vertices[vertex]!, flat };
    offCut = Math.max(offCut, moved.offCut);
    const world = layoutOf(newCoarse, newCoarse.panels[index]!);
    for (const [vertex, flat] of moved.flat) {
      const at = world(flat);
      if (!at) refuse(`${panel.id} reaches past its new cut`);
      vertices[vertex] = { ...vertices[vertex]!, world: at! };
    }
    const kept = meshKept(oldDense, vertices, oldDense.panels[index]!);
    longestStretch = Math.max(longestStretch, kept.longest);
    spoiled ??= kept.spoiled;
  }
  const scene = assemble(newCoarse, oldDense, vertices, movedSeams);
  joinsKept(newCoarse, scene, new Set(changed.map(({ index }) => index)));
  const ids = changed.map(({ panel }) => panel.id);
  const candidate = (): RemeshCandidate => ({
    scene,
    changed: ids,
    edgeMm: usualEdgeMm(
      oldDense,
      changed.map(({ index }) => oldDense.panels[index]!),
    ),
  });
  if (spoiled) return { ok: false, reason: spoiled, candidate: candidate() };
  return {
    ok: true,
    scene,
    changed: ids,
    longestStretch,
    offCutMm: offCut * 1000,
    ...(longestStretch > REFINE_FROM ? { refine: candidate() } : {}),
  };
}

/** Same panels, seams, buttons and tacks in the old and new pattern and in the dense shirt. */
function sameStructure(
  oldCoarse: DenseMeshScene,
  newCoarse: DenseMeshScene,
  oldDense: DenseMeshScene,
) {
  const ids = (scene: DenseMeshScene) => scene.panels.map(({ id }) => id).join(',');
  if (ids(oldCoarse) !== ids(newCoarse)) refuse('the pattern has other panels');
  if (ids(oldCoarse) !== ids(oldDense)) refuse('the dense shirt has other panels');
  const detail = (s: DenseMeshScene) => JSON.stringify(s.panels.map((p) => p.meshDetail));
  if (detail(oldCoarse) !== detail(newCoarse)) refuse('the pattern has other mesh regions');
  if (
    oldCoarse.seams.length !== newCoarse.seams.length ||
    oldCoarse.seams.length !== oldDense.seams.length
  )
    refuse('the pattern has other seams');
  const owner = (scene: DenseMeshScene) => {
    const panelOf = panelIndex(scene);
    return (vertex: number) => panelOf[vertex] ?? -1;
  };
  const owners = [oldCoarse, newCoarse, oldDense].map(owner);
  const seamPanels = (scene: DenseMeshScene, of: (vertex: number) => number, index: number) => {
    const { pairs } = scene.seams[index]!;
    if (!pairs.length) return '';
    return `${of(pairs[0]![0])}/${of(pairs[0]![1])}/${of(pairs.at(-1)![0])}/${of(pairs.at(-1)![1])}`;
  };
  oldCoarse.seams.forEach((seam, index) => {
    const others = [newCoarse, oldDense].map((scene) => scene.seams[index]!);
    if (others.some((other) => other.operation !== seam.operation))
      refuse(`seam ${index + 1} is sewn at another step`);
    const sides = [oldCoarse, newCoarse, oldDense].map((scene, at) =>
      seamPanels(scene, owners[at]!, index),
    );
    if (sides[0] !== sides[1] || sides[0] !== sides[2])
      refuse(`seam ${index + 1} joins other panels`);
  });
  for (const field of JOINS) {
    const list = (scene: DenseMeshScene) => (scene[field] ?? []) as readonly Join[];
    const named = (scene: DenseMeshScene) =>
      list(scene)
        .map(({ id }) => id ?? '')
        .join(',');
    if (named(oldCoarse) !== named(newCoarse) || named(oldCoarse) !== named(oldDense))
      refuse(`the pattern has other ${field}`);
  }
  const fields = new Set([...Object.keys(oldCoarse), ...Object.keys(newCoarse)]);
  for (const field of fields) {
    if (MESH_FIELDS.has(field)) continue;
    if (JSON.stringify(oldCoarse[field]) !== JSON.stringify(newCoarse[field]))
      refuse(`the pattern's ${field} changed`);
  }
}

function panelIndex(scene: DenseMeshScene) {
  const of = new Int32Array(scene.vertices.length).fill(-1);
  scene.panels.forEach(({ vertexStart, vertexCount }, index) =>
    of.fill(index, vertexStart, vertexStart + vertexCount),
  );
  return of;
}

function panelChanged(
  oldCoarse: DenseMeshScene,
  newCoarse: DenseMeshScene,
  before: Panel,
  after: Panel,
) {
  if (before.vertexCount !== after.vertexCount) return true;
  for (let k = 0; k < before.vertexCount; k++) {
    const a = oldCoarse.vertices[before.vertexStart + k]!;
    const b = newCoarse.vertices[after.vertexStart + k]!;
    if (a.flat[0] !== b.flat[0] || a.flat[1] !== b.flat[1]) return true;
    if (a.world[0] !== b.world[0] || a.world[1] !== b.world[1] || a.world[2] !== b.world[2])
      return true;
  }
  const triangles = (scene: DenseMeshScene, panel: Panel) =>
    scene.triangles
      .filter(([a]) => a >= panel.vertexStart && a < panel.vertexStart + panel.vertexCount)
      .map((triangle) => triangle.map((vertex) => vertex - panel.vertexStart).join(','))
      .join(';');
  return triangles(oldCoarse, before) !== triangles(newCoarse, after);
}

type Loop = Readonly<{
  vertices: readonly number[];
  points: readonly Flat[];
  at: readonly number[];
  length: number;
}>;

/** The one border loop of a panel, walked the way its triangles turn, with the length along it. */
function borderLoop(scene: DenseMeshScene, panel: Panel): Loop {
  const inside = (vertex: number) =>
    vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
  const edges = new Map<string, number>();
  const next = new Map<number, number>();
  for (const triangle of scene.triangles) {
    if (!inside(triangle[0])) continue;
    for (let k = 0; k < 3; k++) {
      const a = triangle[k]!,
        b = triangle[(k + 1) % 3]!;
      const key = a < b ? `${a}/${b}` : `${b}/${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let border = 0;
  for (const triangle of scene.triangles) {
    if (!inside(triangle[0])) continue;
    for (let k = 0; k < 3; k++) {
      const a = triangle[k]!,
        b = triangle[(k + 1) % 3]!;
      if (edges.get(a < b ? `${a}/${b}` : `${b}/${a}`) !== 1) continue;
      if (next.has(a)) refuse(`${panel.id} has a pinched border`);
      next.set(a, b);
      border++;
    }
  }
  if (!border) refuse(`${panel.id} has no border`);
  const start = Math.min(...next.keys());
  const vertices = [start];
  for (let vertex = next.get(start)!; vertex !== start; vertex = next.get(vertex)!) {
    if (vertex === undefined || vertices.length > border) refuse(`${panel.id} has a broken border`);
    vertices.push(vertex);
  }
  if (vertices.length !== border) refuse(`${panel.id} has a hole`);
  const points = vertices.map((vertex) => scene.vertices[vertex]!.flat);
  const at = [0];
  for (let k = 1; k <= points.length; k++)
    at.push(at[k - 1]! + distance(points[k - 1]!, points[k % points.length]!));
  return { vertices, points, at, length: at[points.length]! };
}

const distance = (a: Flat, b: Flat) =>
  Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));

/** The point at a length along a loop; a length that falls on a vertex gives that vertex exactly. */
function pointAt(loop: Loop, s: number): Flat {
  let along = s % loop.length;
  if (along < 0) along += loop.length;
  let lo = 0,
    hi = loop.points.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (loop.at[mid]! <= along) lo = mid;
    else hi = mid;
  }
  const span = loop.at[lo + 1]! - loop.at[lo]!;
  const t = span > 0 ? (along - loop.at[lo]!) / span : 0;
  if (t === 0) return loop.points[lo]!;
  const a = loop.points[lo]!,
    b = loop.points[(lo + 1) % loop.points.length]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Where along a loop a point lies, and how far from it. */
function lengthOn(loop: Loop, point: Flat): { s: number; off: number } {
  let best = { s: 0, off: Infinity };
  for (let k = 0; k < loop.points.length; k++) {
    const a = loop.points[k]!,
      b = loop.points[(k + 1) % loop.points.length]!;
    if (point[0] === a[0] && point[1] === a[1]) return { s: loop.at[k]!, off: 0 };
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const span = dx * dx + dy * dy;
    let t = span > 0 ? ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / span : 0;
    t = Math.max(0, Math.min(1, t));
    const off = distance(point, [a[0] + dx * t, a[1] + dy * t]);
    if (off < best.off)
      best = {
        s: t === 1 ? loop.at[k + 1]! : loop.at[k]! + (loop.at[k + 1]! - loop.at[k]!) * t,
        off,
      };
  }
  return best;
}

/** The places of a loop where the cut turns sharper than CORNER_COS, in loop order. */
function corners(loop: Loop): number[] {
  const count = loop.points.length;
  const found: number[] = [];
  for (let k = 0; k < count; k++) {
    const a = loop.points[(k + count - 1) % count]!,
      p = loop.points[k]!,
      b = loop.points[(k + 1) % count]!;
    const ux = p[0] - a[0],
      uy = p[1] - a[1],
      vx = b[0] - p[0],
      vy = b[1] - p[1];
    if ((ux * vx + uy * vy) / Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy)) < CORNER_COS)
      found.push(k);
  }
  return found;
}

/**
 * The corners of the old cut paired with those of the new one: the same number, in the same turn,
 * the pairing that keeps them closest. Each with its length along the old and the new loop, both
 * counted on from the first corner, so they grow.
 */
function matchCorners(id: string, before: Loop, after: Loop) {
  const old = corners(before);
  const now = corners(after);
  if (old.length < 2 || old.length !== now.length) refuse(`the corners of ${id} changed`);
  let turn = 0;
  let closest = Infinity;
  for (let r = 0; r < now.length; r++) {
    let cost = 0;
    for (let k = 0; k < old.length; k++) {
      const gap = distance(before.points[old[k]!]!, after.points[now[(k + r) % now.length]!]!);
      cost += gap * gap;
    }
    if (cost < closest) {
      closest = cost;
      turn = r;
    }
  }
  const anchors = old.map((k, j) => ({ old: k, now: now[(j + turn) % now.length]! }));
  const oldS = anchors.map(({ old: k }) => before.at[k]!);
  const newS: number[] = [];
  for (const { now: k } of anchors) {
    let s = after.at[k]!;
    if (newS.length && s < newS.at(-1)!) s += after.length;
    newS.push(s);
  }
  oldS.push(oldS[0]! + before.length);
  newS.push(newS[0]! + after.length);
  if (newS.at(-2)! >= newS.at(-1)!) refuse(`the corners of ${id} come in another order`);
  return { anchors, oldS, newS };
}

/** A border run between two corners that the edit left as it was: its old and new vertices match. */
function sameRun(
  before: Loop,
  after: Loop,
  from: { old: number; now: number },
  to: { old: number; now: number },
) {
  const span = (to.old - from.old + before.points.length) % before.points.length;
  if (span !== (to.now - from.now + after.points.length) % after.points.length) return false;
  for (let step = 0; step <= span; step++) {
    const a = before.points[(from.old + step) % before.points.length]!;
    const b = after.points[(from.now + step) % after.points.length]!;
    if (a[0] !== b[0] || a[1] !== b[1]) return false;
  }
  return true;
}

/** The point at a length along an open line; its ends give the end points exactly. */
function alongLine(points: readonly Flat[], at: readonly number[], s: number): Flat {
  if (s <= 0) return points[0]!;
  if (s >= at.at(-1)!) return points.at(-1)!;
  let lo = 0,
    hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at[mid]! <= s) lo = mid;
    else hi = mid;
  }
  const t = (s - at[lo]!) / (at[lo + 1]! - at[lo]!);
  if (t === 0) return points[lo]!;
  const a = points[lo]!,
    b = points[lo + 1]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const lengths = (points: readonly Flat[]) => {
  const at = [0];
  for (let k = 1; k < points.length; k++)
    at.push(at[k - 1]! + distance(points[k - 1]!, points[k]!));
  return at;
};

/**
 * The new flat points of a changed panel's dense vertices.
 *   - The cut: each border vertex keeps its share of the length between the same two corners, or
 *     between a corner and a seam station on the cut.
 *   - The sewing lines (inside the panel or on its cut, their stations are mesh edges): each
 *     station keeps its share of its line's length, the ends go to the new ends.
 *   - A station on the cut holds the cut there as a corner does, so the two rules agree.
 *   - A button or tack on a vertex of its own: that vertex goes to the new pattern's point.
 *   - Every other vertex: the harmonic blend of those moves over the mesh (Gauss–Seidel).
 * A run of cut or a sewing line the edit did not touch keeps its bytes.
 */
function movePanel(
  oldCoarse: DenseMeshScene,
  newCoarse: DenseMeshScene,
  oldDense: DenseMeshScene,
  index: number,
) {
  const panel = oldDense.panels[index]!;
  const { id, vertexStart, vertexCount } = panel;
  const before = borderLoop(oldCoarse, oldCoarse.panels[index]!);
  const after = borderLoop(newCoarse, newCoarse.panels[index]!);
  const { anchors, oldS, newS } = matchCorners(id, before, after);
  const kept = anchors.map((from, k) =>
    sameRun(before, after, from, anchors[(k + 1) % anchors.length]!),
  );

  const target = new Map<number, Flat>();
  const pin = (vertex: number, point: Flat) => {
    const was = target.get(vertex);
    if (was && distance(was, point) > ON_CUT_M) refuse(`a point of ${id} is pulled two ways`);
    if (!was) target.set(vertex, point);
  };

  const dense = borderLoop(oldDense, panel);
  // where each dense border vertex lies along the old cut, counted on from the first corner
  const runOf = (along: number) => {
    let run = 0;
    while (run < anchors.length - 1 && oldS[run + 1]! <= along) run++;
    return run;
  };
  const alongOld = dense.points.map((point) => {
    const { s, off } = lengthOn(before, point);
    if (off > ON_CUT_M)
      refuse(`the dense border of ${id} is off its cut by ${(off * 1000).toFixed(2)} mm`);
    return s < oldS[0]! ? s + before.length : s;
  });

  const inside = (scene: DenseMeshScene, vertex: number) => {
    const { vertexStart: from, vertexCount: count } = scene.panels[index]!;
    return vertex >= from && vertex < from + count;
  };
  const movedSeams = new Set<number>();
  oldDense.seams.forEach((seam, seamIndex) => {
    for (const side of [0, 1] as const) {
      const stations = seam.pairs.map((pair) => pair[side]);
      const on = stations.filter((vertex) => inside(oldDense, vertex)).length;
      if (!on) continue;
      const fresh = newCoarse.seams[seamIndex]!.pairs.map((pair) => pair[side]);
      const old = oldCoarse.seams[seamIndex]!.pairs.map((pair) => pair[side]);
      if (on !== stations.length || !fresh.every((vertex) => inside(newCoarse, vertex)))
        refuse(`seam ${seamIndex + 1} runs over ${id} and another panel`);
      const from = stations.map((vertex) => oldDense.vertices[vertex]!.flat);
      const ends = [old[0]!, old.at(-1)!].map((vertex) => oldCoarse.vertices[vertex]!.flat);
      if (distance(ends[0]!, from[0]!) > ON_CUT_M || distance(ends[1]!, from.at(-1)!) > ON_CUT_M)
        refuse(`the dense shirt sews seam ${seamIndex + 1} elsewhere`);
      const to = fresh.map((vertex) => newCoarse.vertices[vertex]!.flat);
      const unchanged =
        old.length === fresh.length &&
        old.every((vertex, k) => {
          const a = oldCoarse.vertices[vertex]!.flat;
          return a[0] === to[k]![0] && a[1] === to[k]![1];
        });
      if (unchanged) {
        stations.forEach((vertex, k) => pin(vertex, from[k]!));
        continue;
      }
      movedSeams.add(seamIndex);
      const was = lengths(from);
      const now = lengths(to);
      if (!(was.at(-1)! > 0) || !(now.at(-1)! > 0))
        refuse(`seam ${seamIndex + 1} has no length on ${id}`);
      stations.forEach((vertex, k) => {
        const point =
          k === 0
            ? to[0]!
            : k === stations.length - 1
              ? to.at(-1)!
              : alongLine(to, now, (was[k]! / was.at(-1)!) * now.at(-1)!);
        pin(vertex, point);
      });
    }
  });

  // A seam station on the border holds the border there too: between corners and such stations each
  // border vertex keeps its share of the length, so the border and the seam never pull a point two
  // ways. A stretch between two of them that the edit left as it was keeps its bytes.
  let offCut = 0;
  type Hold = { old: number; now: number; still: boolean };
  const holds: Hold[][] = anchors.map(() => []);
  dense.vertices.forEach((vertex, k) => {
    const point = target.get(vertex);
    if (!point) return;
    const was = dense.points[k]!;
    const along = alongOld[k]!;
    const run = runOf(along);
    const { s, off } = lengthOn(after, point);
    offCut = Math.max(offCut, off);
    if (along === oldS[run]) {
      if (distance(point, pointAt(after, newS[run]!)) > ON_CUT_M)
        refuse(`a point of ${id} is pulled two ways`);
      return;
    }
    const now = [s, s + after.length, s - after.length].find(
      (now) => now >= newS[run]! - ON_CUT_M && now <= newS[run + 1]! + ON_CUT_M,
    );
    if (now === undefined) return refuse(`a seam pulls the border of ${id} past a corner`);
    holds[run]!.push({
      old: along,
      now: Math.min(Math.max(now, newS[run]!), newS[run + 1]!),
      still: point[0] === was[0] && point[1] === was[1],
    });
  });
  const stops = holds.map((inner, run) => {
    inner.sort((a, b) => a.old - b.old);
    const all = [
      { old: oldS[run]!, now: newS[run]!, still: true },
      ...inner,
      { old: oldS[run + 1]!, now: newS[run + 1]!, still: true },
    ];
    for (let k = 1; k < all.length; k++)
      if (all[k]!.now < all[k - 1]!.now) refuse(`the seams on the border of ${id} cross`);
    return all;
  });
  dense.vertices.forEach((vertex, k) => {
    if (target.has(vertex)) return;
    const point = dense.points[k]!;
    const along = alongOld[k]!;
    const run = runOf(along);
    const all = stops[run]!;
    let stop = 0;
    while (stop < all.length - 2 && all[stop + 1]!.old <= along) stop++;
    const from = all[stop]!,
      to = all[stop + 1]!;
    if (kept[run] && from.still && to.still) return pin(vertex, point);
    const share = (along - from.old) / (to.old - from.old);
    const moved = pointAt(after, from.now + share * (to.now - from.now));
    offCut = Math.max(offCut, lengthOn(after, moved).off);
    pin(vertex, moved);
  });
  if (offCut > ON_CUT_M)
    refuse(`the border of ${id} leaves the new cut by ${(offCut * 1000).toFixed(2)} mm`);

  // A button or tack the build put on a vertex of its own takes that vertex to where the new pattern
  // puts it, unless the vertex is already held by the cut or a seam.
  for (const field of JOINS)
    (oldDense[field] ?? []).forEach((join, index) => {
      for (const side of ['a', 'b'] as const) {
        const { vertices: around, weights } = join[side];
        const own = weights.indexOf(1);
        if (own < 0 || weights.some((weight, k) => k !== own && weight !== 0)) continue;
        const vertex = around[own]!;
        if (!inside(oldDense, vertex) || target.has(vertex)) continue;
        pin(vertex, joinPoint(newCoarse, newCoarse[field]![index]![side]));
      }
    });

  // the free vertices follow by the harmonic blend of the pinned moves
  const dx = new Float64Array(vertexCount);
  const dy = new Float64Array(vertexCount);
  const pinned = new Uint8Array(vertexCount);
  for (const [vertex, point] of target) {
    const local = vertex - vertexStart;
    const was = oldDense.vertices[vertex]!.flat;
    pinned[local] = 1;
    dx[local] = point[0] - was[0];
    dy[local] = point[1] - was[1];
  }
  const near: Set<number>[] = Array.from({ length: vertexCount }, () => new Set());
  for (const triangle of oldDense.triangles) {
    if (triangle[0] < vertexStart || triangle[0] >= vertexStart + vertexCount) continue;
    for (let k = 0; k < 3; k++) {
      const a = triangle[k]! - vertexStart,
        b = triangle[(k + 1) % 3]! - vertexStart;
      near[a]!.add(b);
      near[b]!.add(a);
    }
  }
  const ring = near.map((set) => Int32Array.from([...set].sort((a, b) => a - b)));
  for (let sweep = 0; ; sweep++) {
    let most = 0;
    for (let local = 0; local < vertexCount; local++) {
      if (pinned[local]) continue;
      const around = ring[local]!;
      if (!around.length) refuse(`${id} has a loose point`);
      let sx = 0,
        sy = 0;
      for (let k = 0; k < around.length; k++) {
        sx += dx[around[k]!]!;
        sy += dy[around[k]!]!;
      }
      const ex = sx / around.length - dx[local]!;
      const ey = sy / around.length - dy[local]!;
      dx[local] += SOR * ex;
      dy[local] += SOR * ey;
      most = Math.max(most, Math.abs(ex), Math.abs(ey));
    }
    if (most < SETTLED_M) break;
    if (sweep === SWEEPS_MAX) refuse(`${id} does not settle on its new cut`);
  }
  const flat = new Map<number, Flat>();
  for (let local = 0; local < vertexCount; local++) {
    const vertex = vertexStart + local;
    if (pinned[local]) {
      flat.set(vertex, target.get(vertex)!);
      continue;
    }
    const was = oldDense.vertices[vertex]!.flat;
    flat.set(vertex, [was[0] + dx[local]!, was[1] + dy[local]!]);
  }
  return { flat, offCut, movedSeams };
}

/** The starting place of a flat point of a panel, read off the new pattern's triangles. */
function layoutOf(scene: DenseMeshScene, panel: Panel) {
  const cell = 0.02;
  const grid = new Map<string, (readonly [number, number, number])[]>();
  const inside = (vertex: number) =>
    vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
  for (const triangle of scene.triangles) {
    if (!inside(triangle[0])) continue;
    const xs = triangle.map((vertex) => scene.vertices[vertex]!.flat[0]);
    const ys = triangle.map((vertex) => scene.vertices[vertex]!.flat[1]);
    for (
      let gx = Math.floor(Math.min(...xs) / cell);
      gx <= Math.floor(Math.max(...xs) / cell);
      gx++
    )
      for (
        let gy = Math.floor(Math.min(...ys) / cell);
        gy <= Math.floor(Math.max(...ys) / cell);
        gy++
      ) {
        const key = `${gx},${gy}`;
        grid.set(key, [...(grid.get(key) ?? []), triangle]);
      }
  }
  return (point: Flat): World | undefined => {
    const gx = Math.floor(point[0] / cell),
      gy = Math.floor(point[1] / cell);
    let best:
      | { triangle: readonly [number, number, number]; weights: number[]; worst: number }
      | undefined;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const triangle of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
          const [a, b, c] = triangle.map((vertex) => scene.vertices[vertex]!.flat) as [
            Flat,
            Flat,
            Flat,
          ];
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          if (area === 0) continue;
          const wb = ((point[0] - a[0]) * (c[1] - a[1]) - (point[1] - a[1]) * (c[0] - a[0])) / area;
          const wc = ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0])) / area;
          const weights = [1 - wb - wc, wb, wc];
          const worst = Math.min(...weights);
          if (!best || worst > best.worst) best = { triangle, weights, worst };
        }
    if (!best) return undefined;
    const [a, b, c] = best.triangle.map((vertex) => scene.vertices[vertex]!.flat) as [
      Flat,
      Flat,
      Flat,
    ];
    const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
    if (best.worst * longest < -ON_CUT_M) return undefined;
    const clamped = best.weights.map((weight) => Math.max(0, weight));
    const sum = clamped[0]! + clamped[1]! + clamped[2]!;
    const world = best.triangle.map((vertex) => scene.vertices[vertex]!.world);
    return [0, 1, 2].map((axis) =>
      [0, 1, 2].reduce(
        (total, corner) => total + (clamped[corner]! / sum) * world[corner]![axis]!,
        0,
      ),
    ) as unknown as World;
  };
}

/** The longest stretch of an edge of the panel; spoiled: a triangle turned over or an edge grew too long. */
function meshKept(oldDense: DenseMeshScene, vertices: readonly Vertex[], panel: Panel) {
  let longest = 1;
  let turned = false;
  for (const triangle of oldDense.triangles) {
    if (triangle[0] < panel.vertexStart || triangle[0] >= panel.vertexStart + panel.vertexCount)
      continue;
    const area = (points: readonly Vertex[]) => {
      const [a, b, c] = triangle.map((vertex) => points[vertex]!.flat) as [Flat, Flat, Flat];
      return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    };
    const was = area(oldDense.vertices);
    if (area(vertices) * Math.sign(was) <= 0) turned = true;
    for (let k = 0; k < 3; k++) {
      const a = triangle[k]!,
        b = triangle[(k + 1) % 3]!;
      const stretch =
        distance(vertices[a]!.flat, vertices[b]!.flat) /
        distance(oldDense.vertices[a]!.flat, oldDense.vertices[b]!.flat);
      longest = Math.max(longest, stretch);
    }
  }
  const spoiled = turned
    ? `a triangle of ${panel.id} turns over`
    : longest > STRETCH_MAX
      ? `an edge of ${panel.id} grows ${longest.toFixed(2)} times`
      : undefined;
  return { longest, spoiled };
}

/**
 * The edge a remesh splits from, mm (3..100): a quarter longer than 95 of 100 edges of the panels in
 * their flat. A few long edges inside a panel do not let a stretched one stay, and an edge grown less
 * than REFINE_FROM is not split.
 */
function usualEdgeMm(scene: DenseMeshScene, panels: readonly Panel[]) {
  const seen = new Set<string>();
  const lengths: number[] = [];
  for (const triangle of scene.triangles) {
    if (
      !panels.some(
        ({ vertexStart, vertexCount }) =>
          triangle[0] >= vertexStart && triangle[0] < vertexStart + vertexCount,
      )
    )
      continue;
    for (let k = 0; k < 3; k++) {
      const a = Math.min(triangle[k]!, triangle[(k + 1) % 3]!),
        b = Math.max(triangle[k]!, triangle[(k + 1) % 3]!);
      if (seen.has(`${a}/${b}`)) continue;
      seen.add(`${a}/${b}`);
      lengths.push(distance(scene.vertices[a]!.flat, scene.vertices[b]!.flat));
    }
  }
  lengths.sort((x, y) => x - y);
  const usual = lengths[Math.floor((lengths.length - 1) * 0.95)] ?? 0;
  return Math.min(100, Math.max(3, usual * REFINE_FROM * 1000));
}

type ChainMetrics = Readonly<{ lengthsM: readonly [number, number]; weightsM: readonly number[] }>;

/**
 * The dense shirt with its moved vertices. Its other fields are the dense build's own (the pattern
 * fields are the same, see sameStructure); a seam's other fields come from the new pattern, as the
 * dense build passes them on. A seam whose stations moved keeps its own station weights, scaled
 * so they add up to the new sewing length (the stations kept their shares of their lines).
 */
function assemble(
  newCoarse: DenseMeshScene,
  oldDense: DenseMeshScene,
  vertices: readonly Vertex[],
  movedSeams: ReadonlySet<number>,
): DenseMeshScene {
  return {
    ...oldDense,
    vertices,
    seams: oldDense.seams.map((seam, index) => {
      const { pairs: _, ...pattern } = newCoarse.seams[index]!;
      const joined = { ...seam, ...pattern };
      const fresh = pattern.chainMetrics as ChainMetrics | undefined;
      if (!fresh || (!movedSeams.has(index) && fresh.weightsM.length === seam.pairs.length))
        return joined;
      // the pattern has other stations here than the dense shirt, which keeps its own and their weights
      if (!movedSeams.has(index)) return { ...joined, chainMetrics: seam.chainMetrics };
      const own = seam.chainMetrics as ChainMetrics | undefined;
      if (!own || own.weightsM.length !== seam.pairs.length)
        refuse(`seam ${index + 1} has no weights for its stations`);
      let total = 0;
      for (const weight of own!.weightsM) total += weight;
      const scale = (0.5 * (fresh.lengthsM[0] + fresh.lengthsM[1])) / total;
      return {
        ...joined,
        chainMetrics: { ...fresh, weightsM: own!.weightsM.map((weight) => weight * scale) },
      };
    }),
  };
}

/** The flat point of one side of a button or tack. */
function joinPoint(scene: DenseMeshScene, side: Side): Flat {
  let x = 0,
    y = 0;
  side.vertices.forEach((vertex, k) => {
    x += side.weights[k]! * scene.vertices[vertex]!.flat[0];
    y += side.weights[k]! * scene.vertices[vertex]!.flat[1];
  });
  return [x, y];
}

/** Buttons, tacks and seam ends of the changed panels stay where the new pattern puts them. */
function joinsKept(newCoarse: DenseMeshScene, dense: DenseMeshScene, changed: ReadonlySet<number>) {
  const coarsePanel = panelIndex(newCoarse);
  for (const field of JOINS) {
    (newCoarse[field] ?? []).forEach((join, index) => {
      for (const side of ['a', 'b'] as const) {
        if (!changed.has(coarsePanel[join[side].vertices[0]!]!)) continue;
        const drift = distance(
          joinPoint(newCoarse, join[side]),
          joinPoint(dense, dense[field]![index]![side]),
        );
        if (drift > JOIN_DRIFT_M)
          refuse(`${join.id ?? field} moves ${(drift * 1000).toFixed(1)} mm off its place`);
      }
    });
  }
  newCoarse.seams.forEach(({ pairs }, index) => {
    const own = dense.seams[index]!.pairs;
    if (!pairs.length) return;
    for (const side of [0, 1] as const)
      for (const [coarse, fine] of [
        [pairs[0]![side], own[0]![side]],
        [pairs.at(-1)![side], own.at(-1)![side]],
      ] as const) {
        if (!changed.has(coarsePanel[coarse]!)) continue;
        const drift = distance(newCoarse.vertices[coarse]!.flat, dense.vertices[fine]!.flat);
        if (drift > ON_CUT_M)
          refuse(`seam ${index + 1} ends ${(drift * 1000).toFixed(2)} mm off its place`);
      }
  });
}
