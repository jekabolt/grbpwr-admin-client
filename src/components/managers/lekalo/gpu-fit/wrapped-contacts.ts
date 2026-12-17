import { Line3, Triangle, Vector3 } from 'three';

type Point = readonly [number, number, number];
export type WrappedLayers = {
  inner: readonly string[];
  outer: readonly string[];
  axisM: readonly [Point, Point];
};

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Placement = {
  origin: ArrayLike<number>;
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
};

// Check the actual initial triangles after remeshing and all user moves.
// A cylinder between the two surfaces certifies that they start apart.
// Projection along the axis preserves radial distance. The outer minimum
// can be inside an edge even if every vertex clears the inner surface.
export function wrappedContacts(
  mesh: Placement,
  panels: readonly Panel[],
  groups: readonly WrappedLayers[],
) {
  const panelById = new Map(panels.map((p) => [p.id, p]));
  const origin = new Vector3().fromArray(mesh.origin);
  const zero = new Vector3();
  const result: WrappedLayers[] = [];
  for (const group of groups) {
    const { inner, outer, axisM } = group;
    if (!inner.length || !outer.length) throw Error('missing wrapped layer');
    const start = new Vector3().fromArray(axisM[0]).sub(origin);
    const axis = new Vector3().fromArray(axisM[1]).sub(origin).sub(start);
    if (!(axis.lengthSq() > 0)) throw Error('missing layer axis');
    axis.normalize();
    const points = new Map<number, Vector3>();
    let high = 0,
      low = Infinity;
    for (const id of [...inner, ...outer]) {
      const panel = panelById.get(id);
      if (!panel) throw Error('missing wrapped panel ' + id);
      for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
        const p = new Vector3().fromArray(mesh.positions, 4 * i).sub(start);
        p.addScaledVector(axis, -axis.dot(p));
        if (inner.includes(id)) high = Math.max(high, p.lengthSq());
        else points.set(i, p);
      }
    }
    const nearest = new Vector3(),
      triangle = new Triangle(),
      edge = new Line3();
    for (let j = 0; j < mesh.indices.length; j += 3) {
      const a = points.get(mesh.indices[j]!);
      if (!a) continue;
      const b = points.get(mesh.indices[j + 1]!),
        c = points.get(mesh.indices[j + 2]!);
      if (!b || !c) throw Error('incomplete wrapped triangle');
      triangle.set(a, b, c);
      if (triangle.getArea()) {
        triangle.closestPointToPoint(zero, nearest);
        low = Math.min(low, nearest.lengthSq());
      } else {
        // Edges parallel to the axis collapse to a point on projection.
        low = Math.min(low, a.lengthSq());
        for (const [p, q] of [
          [a, b],
          [b, c],
          [c, a],
        ] as const) {
          if (p.equals(q)) continue;
          edge.set(p, q).closestPointToPoint(zero, true, nearest);
          low = Math.min(low, nearest.lengthSq());
        }
      }
    }
    if (!Number.isFinite(high + low)) throw Error('missing wrapped geometry');
    if (high < low) result.push(group);
  }
  return result;
}
