import { type ClothSolver, GRAB_STIFFNESS } from './vendor/cloth-gpu/src/solver.js';

type Hand = Pick<ClothSolver, 'grab' | 'moveGrab' | 'release'>;

type End = { vertices: readonly number[]; weights: readonly number[] };

type Pattern = {
  uv: ArrayLike<number>;
  originalAreaM2?: readonly number[];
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
  const third = new Float64Array(pattern ? indices.length / 3 : 0);
  if (pattern) {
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
      third[t / 3] = cross / 6;
      for (const v of [a, b, c]) area[v] = area[v]! + cross / 6;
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
    // At a new boundary point outside the old triangulation there
    // is no local sample. Keep the piece density fallback there.
    const original = pattern?.originalAreaM2?.[v];
    let remaining = original ? original - covered : covered * growth[v]!;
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
  // Integrate the linear pressure on each triangle against the
  // vertex shape functions. For pressure from corner i the integrals
  // of Ni² and Ni Nj are area/6 and area/12. Compared with the lumped
  // area/3, half stays at i and a quarter goes to each neighbour.
  // Keep the part of an immovable neighbour at the loaded corner.
  function integrate(load: Map<number, number>, masses: ArrayLike<number>) {
    if (!pattern) return load;
    const result = new Map(load);
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t]!;
      const b = indices[t + 1]!;
      const c = indices[t + 2]!;
      if (!load.has(a) && !load.has(b) && !load.has(c)) continue;
      const share = third[t / 3]!;
      if (!share) continue;
      for (const i of [a, b, c]) {
        const force = load.get(i);
        if (!force || !area[i]) continue;
        const part = (force * share) / (4 * area[i]!);
        for (const j of [a, b, c]) {
          if (i === j || !(masses[j]! > 0)) continue;
          result.set(i, result.get(i)! - part);
          result.set(j, (result.get(j) ?? 0) + part);
        }
      }
    }
    return result;
  }
  return { patchAt, largestPanel, integrate };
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
  const { patchAt, largestPanel, integrate } = materialPatches(rings, indices, pattern);

  // A contact can straddle the edge of a patch. Index every loaded
  // corner and count each attachment once. Only follow a single hop.
  type Link = { from: End; far: Map<number, number> };
  const links = new Map<number, Link[]>();
  const possible = new Set<number>();
  function connect(from: End, to: End) {
    const far = new Map<number, number>();
    to.vertices.forEach((v, j) => {
      const w = to.weights[j]!;
      if (!(w > 0) || !rings.has(v)) return;
      for (const [i, fraction] of patchAt(v)) {
        possible.add(i);
        far.set(i, Math.min(1, (far.get(i) ?? 0) + w * fraction));
      }
    });
    const link = { from, far };
    from.vertices.forEach((v, j) => {
      if (!(from.weights[j]! > 0) || !rings.has(v)) return;
      const row = links.get(v) ?? [];
      row.push(link);
      links.set(v, row);
    });
  }
  for (const { a, b } of closures) {
    connect(a, b);
    connect(b, a);
  }

  // A long incident triangle can touch the grip at one corner while
  // its fastening is far outside. Bound partial contacts by the actual
  // reach of this patch on the flat piece, measured from its centre.
  function withinReach(center: number, patch: Map<number, number>, end: End) {
    if (!pattern) return false;
    const { uv } = pattern;
    const x = uv[2 * center]!;
    const y = uv[2 * center + 1]!;
    let radius2 = 0;
    for (const i of patch.keys()) {
      radius2 = Math.max(radius2, (uv[2 * i]! - x) ** 2 + (uv[2 * i + 1]! - y) ** 2);
    }
    const offset = (axis: number, origin: number) =>
      end.vertices.reduce((s, i, j) => s + end.weights[j]! * (uv[2 * i + axis]! - origin), 0);
    return radius2 > 0 && offset(0, x) ** 2 + offset(1, y) ** 2 <= radius2;
  }

  function attached(center: number, patch: Map<number, number>) {
    const extra = new Map<number, number>();
    const seen = new Set<Link>();
    for (const v of patch.keys()) {
      for (const link of links.get(v) ?? []) {
        if (seen.has(link)) continue;
        seen.add(link);
        const { from, far } = link;
        // Across a boundary the joint must be on a triangle incident
        // to the loaded vertex. Sample its linear pressure only there.
        if (from.vertices.some((i, j) => from.weights[j]! > 0 && !patch.has(i))) {
          if (!withinReach(center, patch, from)) continue;
          if (from.vertices.some((i, j) => from.weights[j]! > 0 && !rings.get(v)!.has(i))) continue;
        }
        const share = from.vertices.reduce(
          (sum, i, j) => sum + from.weights[j]! * (patch.get(i) ?? 0),
          0,
        );
        if (!(share > 0)) continue;
        for (const [i, fraction] of far) {
          if (!patch.has(i)) extra.set(i, Math.min(1, (extra.get(i) ?? 0) + share * fraction));
        }
      }
    }
    return extra;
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
      const extra = attached(v, patch);
      for (const [i, share] of extra) mass += masses[i]! * share;
      if (!(mass > 0)) throw new Error('Missing cloth mass at the grab.');
      for (const [i, fraction] of patch)
        if (masses[i]! > 0)
          result.set(i, (result.get(i) ?? 0) + (w * masses[i]! * fraction) / mass);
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
    const result = integrate(shares(vertices, weights), masses);
    try {
      for (const [v, share] of result) {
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
    let previous: number[] | undefined;
    let slow = 0;
    return {
      release,
      endDamping() {
        for (const { id } of anchors) solver.release(id, { endDamping: true });
      },
      // Reset each spring at its current position before advancing. The
      // resulting term penalizes only this step's displacement. It has
      // no force at the start of the step and cannot store a pull.
      damp(positions: Float64Array) {
        for (const { id, vertex } of anchors)
          solver.moveGrab(id, Array.from(positions.subarray(3 * vertex, 3 * vertex + 3)));
      },
      move(next: number[], positions: Float64Array, travel: number) {
        if (next.some((x, k) => previous?.[k] !== x)) slow = 0;
        previous = next.slice();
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
        // A uniform translation stores k * travel² / 2 at most across the
        // entire grip, since the shares sum to one. A bigger patch
        // cannot store more than the original single point spring.
        const scale = length > travel ? travel / length : 1;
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
        // With a limited extension the spring applies only this
        // fraction of the requested force. Use the same fraction
        // of quiet for progress, but keep the full arrival tolerance.
        return (after: Float64Array, quiet: number, quietSteps = 1) => {
          // A move advances one 1/60 s frame, the reference unit
          // of quietSteps. Allow slow progress for the same quiet
          // window as Play. Stop immediately at a block or reversal.
          const left = remaining(after);
          if (left <= quiet || !(left < before)) return false;
          slow = before - left > quiet * scale ? 0 : slow + 1;
          return slow < quietSteps;
        };
      },
    };
  }
  // Three corners belong to a single piece. They can each reach a
  // closed attachment, but a node gets at most one spring.
  // Integration adds at most one ring per patch, including the
  // opposite end of an attachment. A refined patch already reserves
  // its entire panel.
  const limit = pattern ? largest * largest : largest;
  const opposite = new Set(possible);
  if (pattern) for (const v of possible) for (const i of rings.get(v)!) opposite.add(i);
  const capacity = Math.min(rings.size, Math.max(largestPanel, 3 * limit) + opposite.size);
  return { capacity, hold, shares };
}
