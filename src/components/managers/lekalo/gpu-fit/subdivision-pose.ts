import type { SolverScene } from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/library-input';

type Parent = SolverScene & { triangles: readonly (readonly number[])[] };

// remesh-panels appends vertices within each panel. Reuse its original
// material coordinates, not the closest point on an already folded surface.
export function subdivisionPose(parent: Parent, mesh: SolverScene) {
  const ranges = new Map(mesh.panels.map((p) => [p.id, p]));
  const added = new Map<number, number[]>();
  const copies: { from: number; to: number; count: number }[] = [];
  const samples: { i: number; a: number; b: number; c: number; u: number; v: number }[] = [];
  const x = (i: number) => mesh.vertices[i]!.flat[0];
  const known = new Set<number>();
  for (const p of parent.panels) {
    const next = ranges.get(p.id);
    if (!next || next.vertexCount < p.vertexCount) throw Error('Missing parent panel ' + p.id);
    copies.push({ from: 3 * p.vertexStart, to: 3 * next.vertexStart, count: 3 * p.vertexCount });
    const extra = Array.from(
      { length: next.vertexCount - p.vertexCount },
      (_, j) => next.vertexStart + p.vertexCount + j,
    ).sort((a, b) => x(a) - x(b));
    for (let j = 0; j < p.vertexCount; j++) {
      const old = p.vertexStart + j;
      const [a, b] = parent.vertices[old]!.flat;
      const [u, v] = mesh.vertices[next.vertexStart + j]!.flat;
      // Use the material station tolerance from remap_fold_lines.
      if (Math.hypot(a - u, b - v) > 1e-9) throw Error('Moved parent vertex on ' + p.id);
      if (extra.length) added.set(old, extra);
    }
  }
  for (const face of parent.triangles) {
    const [a, b, c] = face as readonly [number, number, number];
    const ids = added.get(a);
    if (!ids) continue;
    const [ax, ay] = parent.vertices[a]!.flat;
    const [bx, by] = parent.vertices[b]!.flat;
    const [cx, cy] = parent.vertices[c]!.flat;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!det) continue;
    const left = Math.min(ax, bx, cx),
      right = Math.max(ax, bx, cx);
    let lo = 0,
      hi = ids.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (x(ids[mid]!) < left) lo = mid + 1;
      else hi = mid;
    }
    for (let j = lo; j < ids.length; j++) {
      const i = ids[j]!;
      if (known.has(i)) continue;
      const [px, py] = mesh.vertices[i]!.flat;
      if (px > right) break;
      const u = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / det;
      const v = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / det;
      // Same tolerance as the core's face_weights on a subdivided edge.
      if (Math.min(u, v, 1 - u - v) < -1e-10) continue;
      samples.push({ i, a, b, c, u, v });
      known.add(i);
    }
  }
  if (parent.vertices.length + samples.length !== mesh.vertices.length)
    throw Error('Missing material triangle for a subdivided vertex');
  const result = new Float64Array(3 * mesh.vertices.length);
  return (pose: Float64Array) => {
    if (pose.length < 3 * parent.vertices.length) throw Error('Missing parent cloth positions');
    for (const { from, to, count } of copies) result.set(pose.subarray(from, from + count), to);
    for (const { i, a, b, c, u, v } of samples) {
      for (let d = 0; d < 3; d++) {
        const base = pose[3 * a + d]!;
        result[3 * i + d] = base + u * (pose[3 * b + d]! - base) + v * (pose[3 * c + d]! - base);
      }
    }
    return result;
  };
}
