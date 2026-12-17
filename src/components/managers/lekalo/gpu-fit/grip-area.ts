type Piece = { id: string; vertexStart: number; vertexCount: number };
type Chart = {
  panels: readonly Piece[];
  vertices: readonly { flat: readonly [number, number] }[];
};
type Cut = Chart & {
  triangles: readonly (readonly number[])[];
  originalGripAreaM2?: readonly number[];
};

// A small edge near a seam can be subdivided much more than the rest
// of the panel. Keep the area of each original one-ring grab in m²,
// interpolated on the same pattern piece before the mesh is discarded.
export function originalGripAreas(source: Cut, dense: Chart) {
  const pieces = new Map(dense.panels.map((p) => [p.id, p]));
  const corners = new Float64Array(source.vertices.length);
  const neighbours = new Map<number, Set<number>>();
  const covered = new Float64Array(source.vertices.length);
  const result = Array<number>(dense.vertices.length).fill(0);
  const points = new Map<number, number[]>();
  const x = (v: number) => dense.vertices[v]!.flat[0];
  for (const p of source.panels) {
    const target = pieces.get(p.id);
    if (!target || (!source.originalGripAreaM2 && target.vertexCount <= p.vertexCount)) continue;
    const ids = Array.from({ length: target.vertexCount }, (_, v) => target.vertexStart + v);
    ids.sort((a, b) => x(a) - x(b));
    for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) points.set(v, ids);
  }
  if (!points.size) return;
  for (const face of source.triangles) {
    const [a, b, c] = face as readonly [number, number, number];
    if (!points.has(a)) continue;
    const [ax, ay] = source.vertices[a]!.flat;
    const [bx, by] = source.vertices[b]!.flat;
    const [cx, cy] = source.vertices[c]!.flat;
    const third = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 6;
    for (const v of face) {
      corners[v] = corners[v]! + third;
      const ring = neighbours.get(v) ?? new Set<number>();
      neighbours.set(v, ring.add(a).add(b).add(c));
    }
  }
  for (const [v, ring] of neighbours) {
    // When local refinement follows a global remesh, carry the
    // starting grip through both steps, including unchanged panels.
    const original = source.originalGripAreaM2?.[v];
    if (original) {
      covered[v] = original;
      continue;
    }
    for (const u of ring) covered[v] = covered[v]! + corners[u]!;
  }
  // Sweep only target points in this triangle's horizontal interval.
  for (const face of source.triangles) {
    const [a, b, c] = face as readonly [number, number, number];
    const ids = points.get(a);
    if (!ids) continue;
    const [ax, ay] = source.vertices[a]!.flat;
    const [bx, by] = source.vertices[b]!.flat;
    const [cx, cy] = source.vertices[c]!.flat;
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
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
    for (let i = lo; i < ids.length; i++) {
      const v = ids[i]!;
      const [u, w] = dense.vertices[v]!.flat;
      if (u > right) break;
      if (result[v]) continue;
      const wa = ((bx - u) * (cy - w) - (cx - u) * (by - w)) / det;
      const wb = ((cx - u) * (ay - w) - (ax - u) * (cy - w)) / det;
      const wc = ((ax - u) * (by - w) - (bx - u) * (ay - w)) / det;
      if (Math.min(wa, wb, wc) < 0) continue;
      result[v] = covered[a]! * wa + covered[b]! * wb + covered[c]! * wc;
    }
  }
  return { originalGripAreaM2: result };
}
