// The dense builder takes a fold line as a chain of the scene's vertices (`{ id, panel, vertices }`,
// the engine's README), the browser as a path on the pattern. The coarse mesh has nodes right on each
// fold line (fashioncraft-input's fold bands), so the chain is those nodes in order along the path.
import { pathFraction, type FoldVec2, type SceneFoldLine } from './fold-terms';

type Scene = Readonly<{
  vertices: readonly Readonly<{ flat: FoldVec2 }>[];
  triangles: readonly (readonly number[])[];
  panels: readonly Readonly<{ id: string; vertexStart: number; vertexCount: number }>[];
  foldLines?: readonly SceneFoldLine[];
}>;

/** A node of the line: where two lines run closer than the band's spacing they share one node, up to
 * 0.45 of a 5 mm step off either; nothing else of the mesh is that close to a fold line. */
const ON_LINE_M = 0.002;

/** Nearest distance (m) from a point to a polyline. */
function distance(p: FoldVec2, path: readonly FoldVec2[]) {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]!,
      [bx, by] = path[i]!;
    const dx = bx - ax,
      dy = by - ay,
      l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2));
    best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
  }
  return best;
}

/** The scene with its fold lines as the builder's vertex chains, one per folding panel; a line with
 * fewer than two nodes on it is left out (the builder would refuse the scene). */
export function foldChainsForBuild<T extends Scene>(scene: T): T {
  if (!scene.foldLines?.length) return scene;
  const edges = new Set<string>();
  for (const t of scene.triangles)
    for (let k = 0; k < 3; k++) {
      const a = t[k]!,
        b = t[(k + 1) % 3]!;
      edges.add(`${Math.min(a, b)},${Math.max(a, b)}`);
    }
  const chains = scene.foldLines.flatMap((line) => {
    // Authored paths are sampled in the flat chart on the finished mesh. Snapping a curve
    // to the nearest chain can pin degenerate triangles at a seam during remeshing.
    if (line.preFold) return [];
    const { panels, path, ...rest } = line;
    return panels.flatMap((id, k) => {
      const panel = scene.panels.find((p) => p.id === id);
      if (!panel || k > 0) return [];
      const on: [number, number][] = [];
      for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) {
        const q = scene.vertices[v]!.flat;
        if (distance(q, path) < ON_LINE_M) on.push([pathFraction(q, path), v]);
      }
      on.sort((a, b) => a[0] - b[0]);
      // the run from the line's start along mesh edges: where the lines close in on each other, past
      // the fold's own length, the shared nodes may leave a step without an edge
      const chain = on.slice(0, 1).map(([, v]) => v);
      for (const [, v] of on.slice(1)) {
        const last = chain.at(-1)!;
        if (!edges.has(`${Math.min(last, v)},${Math.max(last, v)}`)) break;
        chain.push(v);
      }
      return chain.length < 2 ? [] : [{ ...rest, panel: id, vertices: chain }];
    });
  });
  const result = { ...scene, foldLines: chains };
  if (!scene.foldLines.some((line) => line.preFold)) return result;
  return mergeCoincidentAnchors(result);
}

// Match the core's MIN_CONTOUR_EDGE_M for interior points added along a manual fold.
// Otherwise a stitch just microns from a new vertex creates a fixed sliver in dense-build.
type Anchor = { vertices: readonly number[]; weights: readonly number[] };
type Joint = { a: Anchor; b: Anchor };
export function mergeCoincidentAnchors<T extends Scene>(scene: T): T {
  const links = scene as T &
    Partial<Record<'facingTacks' | 'layerTacks' | 'closures', readonly Joint[]>>;
  const snap = (a: Anchor) => {
    const at = (k: 0 | 1) =>
      a.vertices.reduce((s, v, i) => s + a.weights[i]! * scene.vertices[v]!.flat[k], 0);
    const x = at(0),
      y = at(1);
    let best = 0.0001,
      index = -1;
    a.vertices.forEach((v, i) => {
      const p = scene.vertices[v]!.flat;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < best) {
        best = d;
        index = i;
      }
    });
    return index < 0 ? a : { ...a, weights: a.vertices.map((_, i) => (i === index ? 1 : 0)) };
  };
  const out = { ...scene };
  for (const key of ['facingTacks', 'layerTacks', 'closures'] as const) {
    const joints = links[key];
    if (joints)
      Object.assign(out, { [key]: joints.map((j) => ({ ...j, a: snap(j.a), b: snap(j.b) })) });
  }
  return out;
}
