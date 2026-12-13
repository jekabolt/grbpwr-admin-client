import { type ClothSolver, GRAB_STIFFNESS } from './vendor/cloth-gpu/src/solver.js';

type Hand = Pick<ClothSolver, 'grab' | 'moveGrab' | 'release'>;

// Use only triangles connected in the pattern. Spatial neighbours may be
// the opposite side of a fold or a different layer under the pointer.
export function gripSurface(indices: ArrayLike<number>, masses: ArrayLike<number>) {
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

  // Spread each barycentric share over its one-ring in proportion
  // to the cloth mass there. Shares sum to one even at a cut edge.
  function shares(vertices: number[], weights: number[]) {
    const result = new Map<number, number>();
    vertices.forEach((v, j) => {
      const w = weights[j]!;
      if (!w) return;
      const ring = rings.get(v);
      if (!ring) throw new Error('Missing triangles at the cloth grab.');
      let mass = 0;
      for (const i of ring) mass += masses[i]!;
      if (!(mass > 0)) throw new Error('Missing cloth mass at the grab.');
      for (const i of ring)
        if (masses[i]! > 0) result.set(i, (result.get(i) ?? 0) + (w * masses[i]!) / mass);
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
  // Three corner rings are an upper bound even at irregular junctions.
  return { capacity: 3 * largest, hold, shares };
}
