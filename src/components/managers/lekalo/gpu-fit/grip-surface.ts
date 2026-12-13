import { type ClothSolver, GRAB_STIFFNESS } from './vendor/cloth-gpu/src/solver.js';

type Hand = Pick<ClothSolver, 'grab' | 'moveGrab' | 'release'>;

type End = { vertices: readonly number[]; weights: readonly number[] };

type Pattern = {
  uv: ArrayLike<number>;
  panels: readonly { id: string; vertexStart: number; vertexCount: number }[];
  source?: Readonly<Record<string, number>>;
};

// Subdivision reduces the area covered by one ring. Restore the footprint
// in the flat pattern, by the density change of this piece alone. Each
// triangle contributes 1/3 of its area to each corner (common factor omitted).
function materialPatches(
  rings: Map<number, Set<number>>,
  indices: ArrayLike<number>,
  pattern?: Pattern,
) {
  const area = new Float64Array(pattern ? pattern.uv.length / 2 : 0);
  const growth = new Float64Array(area.length);
  let largestPanel = 0;
  if (pattern?.source) {
    for (const { id, vertexStart, vertexCount } of pattern.panels) {
      const count = pattern.source[id];
      if (!count || count >= vertexCount) continue;
      largestPanel = Math.max(largestPanel, vertexCount);
      growth.fill(vertexCount / count - 1, vertexStart, vertexStart + vertexCount);
    }
  }
  if (largestPanel && pattern) {
    const { uv } = pattern;
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t]!;
      const b = indices[t + 1]!;
      const c = indices[t + 2]!;
      const x = uv[2 * a]!;
      const y = uv[2 * a + 1]!;
      const cross = Math.abs(
        (uv[2 * b]! - x) * (uv[2 * c + 1]! - y) - (uv[2 * c]! - x) * (uv[2 * b + 1]! - y),
      );
      for (const v of [a, b, c]) area[v] = area[v]! + cross;
    }
  }

  // Build just the patches needed by a grip or an attachment.
  // Caching every possible grip would grow quadratically on a fine cut.
  function patchAt(v: number) {
    let frontier = rings.get(v);
    if (!frontier) throw new Error('Missing triangles at the cloth grab.');
    const patch = new Map<number, number>();
    for (const i of frontier) patch.set(i, 1);
    if (!growth[v]) return patch;
    let covered = 0;
    for (const i of frontier) covered += area[i]!;
    let remaining = covered * growth[v]!;
    // Advance over connected triangles only. Weight the last ring by
    // the fraction needed, so a small refinement makes a small change.
    while (remaining > 0) {
      const next = new Set<number>();
      for (const i of frontier) for (const j of rings.get(i)!) if (!patch.has(j)) next.add(j);
      if (!next.size) break;
      let added = 0;
      for (const i of next) added += area[i]!;
      if (!(added > 0)) break;
      const fraction = Math.min(1, remaining / added);
      for (const i of next) patch.set(i, fraction);
      remaining -= added;
      frontier = next;
    }
    return patch;
  }
  return { patchAt, largestPanel };
}

// Use only the pattern and explicit closed attachments. Spatial neighbours
// may be the opposite side of a fold or an unrelated layer under the pointer.
export function gripSurface(
  indices: ArrayLike<number>,
  masses: ArrayLike<number>,
  closures: readonly { a: End; b: End }[] = [],
  pattern?: Pattern,
) {
  const rings = new Map<number, Set<number>>();
  let largest = 0;
  for (let i = 0; i < indices.length; i += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const v = indices[i + corner]!;
      let ring = rings.get(v);
      if (!ring) {
        ring = new Set([v]);
        rings.set(v, ring);
      }
      ring.add(indices[i + ((corner + 1) % 3)]!);
      ring.add(indices[i + ((corner + 2) % 3)]!);
      largest = Math.max(largest, ring.size);
    }
  }
  const { patchAt, largestPanel } = materialPatches(rings, indices, pattern);
  let largestLinked = 0;

  // A fastened point is common to two pieces. A patch reaching it
  // carries the material around both ends. Interpolate each end on its
  // own triangle and never propagate the grip through a second closure.
  const linked = new Map<number, Map<number, number>>();
  function connect(from: End, to: End) {
    // Each corner carries a patch of incident triangles. A fastening
    // inside one such triangle belongs to the patch only if every
    // vertex supporting its material point is present. One shared
    // corner of a long triangle is not an attachment to this patch.
    const start = from.vertices.find((_, j) => from.weights[j]! > 0);
    if (start === undefined) return;
    for (const v of rings.get(start) ?? []) {
      const ring = rings.get(v)!;
      if (from.vertices.some((i, j) => from.weights[j]! > 0 && !ring.has(i))) continue;
      const patch = patchAt(v);
      const extra = linked.get(v) ?? new Map<number, number>();
      to.vertices.forEach((u, j) => {
        const w = to.weights[j]!;
        if (!(w > 0)) return;
        if (!rings.has(u)) return;
        for (const [i, fraction] of patchAt(u)) {
          if (!patch.has(i)) extra.set(i, Math.min(1, (extra.get(i) ?? 0) + w * fraction));
        }
      });
      linked.set(v, extra);
      largestLinked = Math.max(largestLinked, extra.size);
      largest = Math.max(largest, ring.size + extra.size);
    }
  }
  for (const { a, b } of closures) {
    connect(a, b);
    connect(b, a);
  }

  // Spread each barycentric share over its patch in proportion
  // to the cloth mass there. Shares sum to one even at a cut edge.
  function shares(vertices: number[], weights: number[]) {
    const result = new Map<number, number>();
    vertices.forEach((v, j) => {
      const w = weights[j]!;
      if (!w) return;
      const patch = patchAt(v);
      let mass = 0;
      for (const [i, fraction] of patch) mass += masses[i]! * fraction;
      const extra = linked.get(v);
      if (extra) for (const [i, share] of extra) mass += masses[i]! * share;
      if (!(mass > 0)) throw new Error('Missing cloth mass at the grab.');
      for (const [i, fraction] of patch)
        if (masses[i]! > 0)
          result.set(i, (result.get(i) ?? 0) + (w * masses[i]! * fraction) / mass);
      if (extra)
        for (const [i, share] of extra)
          if (masses[i]! > 0) result.set(i, (result.get(i) ?? 0) + (w * masses[i]! * share) / mass);
    });
    return result;
  }
  function hold(
    solver: Hand,
    world: Float64Array,
    vertices: number[],
    weights: number[],
    target: number[],
  ) {
    const anchors: { id: number; vertex: number; start: number[]; share: number }[] = [];
    const release = () => {
      for (const { id } of anchors) solver.release(id);
    };
    try {
      for (const [v, share] of shares(vertices, weights)) {
        const start = Array.from(world.subarray(3 * v, 3 * v + 3));
        const id = solver.grab({
          vertices: [v],
          weights: [1],
          target: start,
          stiffness: GRAB_STIFFNESS * share,
        });
        if (id === null) throw new Error('The cloth cannot be held there.');
        anchors.push({ id, vertex: v, start, share });
      }
      if (!anchors.length) throw new Error('The cloth cannot be held there.');
    } catch (error) {
      release();
      throw error;
    }
    const largestShare = Math.max(...anchors.map(({ share }) => share));
    return {
      release,
      move(next: number[], positions: Float64Array, travel: number) {
        // Use the accepted motion, not the last mouse event. A delayed
        // frame or a blocked patch must not wind up the grab springs.
        const shift = target.map((_, k) =>
          anchors.reduce(
            (sum, { vertex, start, share }) =>
              sum + share * (positions[3 * vertex + k]! - start[k]!),
            0,
          ),
        );
        const delta = next.map((x, k) => x - target[k]! - shift[k]!);
        const length = Math.hypot(...delta);
        // A node's share of the translation stores k * share * lead² / 2.
        // Bound it by the energy of the original point spring displaced
        // through a frame of available motion, even on an irregular mesh.
        const lead = travel / Math.sqrt(largestShare);
        const scale = length > lead ? lead / length : 1;
        // Translate the resting patch. Pulling every vertex to a single
        // target would collapse the short edges between them.
        for (const { id, start } of anchors)
          solver.moveGrab(
            id,
            start.map((x, k) => x + shift[k]! + scale * delta[k]!),
          );
        // Compare both positions to the same target. Movement elsewhere
        // on the garment or across the pull cannot prolong a blocked hold.
        const remaining = (x: Float64Array) =>
          Math.hypot(
            ...next.map(
              (goal, k) => goal - vertices.reduce((s, v, j) => s + x[3 * v + k]! * weights[j]!, 0),
            ),
          );
        const before = remaining(positions);
        return (after: Float64Array, quiet: number) => before - remaining(after) > quiet;
      },
    };
  }
  // Three corners belong to a single piece. They can each reach a
  // closed attachment, but a node gets at most one spring.
  const capacity = largestPanel
    ? Math.min(rings.size, Math.max(largestPanel + 3 * largestLinked, 3 * largest))
    : 3 * largest;
  return { capacity, hold, shares };
}
