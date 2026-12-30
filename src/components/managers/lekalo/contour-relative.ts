import { dist, lerp, pathOf, pointAt, project, signedArea, type Path } from 'lib/grade-map/geom';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import { mapCutSpanToSewing } from './authored-yoke';
import { contourMove, moveStations, type Reach, type Station } from './contour-geometry';
import type { ShirtPoint } from './fixture';

export const directions = {
  Down: { x: 0, y: -1 },
  Up: { x: 0, y: 1 },
  Left: { x: -1, y: 0 },
  Right: { x: 1, y: 0 },
} as const;
export type Direction = keyof typeof directions | 'Outside' | 'Inside';

// Intersect adjacent parallel segments at each interior vertex. The end
// normals belong to the selected run, not to the connecting edges.
export function offsetRun(
  vertices: readonly Station[],
  ids: string[],
  amount: number,
  reach: Reach,
) {
  const selected = new Set(ids);
  const winding = signedArea(vertices.map((v) => v.pointMm)) < 0 ? 1 : -1;
  const normals = new Map<string, ShirtPoint>();
  const axes = vertices.map(({ pointMm: a }, i) => {
    const b = vertices[(i + 1) % vertices.length]!.pointMm;
    const length = dist(a, b);
    if (length < 1e-7) return;
    return { x: ((a.y - b.y) * winding) / length, y: ((b.x - a.x) * winding) / length };
  });
  for (const [i, v] of vertices.entries()) {
    if (!selected.has(v.vertexId)) continue;
    const prev = (i + vertices.length - 1) % vertices.length;
    const a = selected.has(vertices[prev]!.vertexId) ? axes[prev] : undefined;
    const b = selected.has(vertices[(i + 1) % vertices.length]!.vertexId) ? axes[i] : undefined;
    const axis = a ?? b;
    if (!axis) throw new Error('Select one continuous edge.');
    if (a && b) {
      const den = 1 + a.x * b.x + a.y * b.y;
      if (den < 0.125) throw new Error('Split the offset at this sharp corner.');
      normals.set(v.vertexId, { x: (a.x + b.x) / den, y: (a.y + b.y) / den });
    } else normals.set(v.vertexId, axis);
  }
  const first = normals.get(ids[0]!)!,
    last = normals.get(ids.at(-1)!)!;
  const weights = moveStations(vertices, ids, { x: 1, y: 0 }, reach).offsets!;
  const before = new Set<string>();
  const start = vertices.findIndex((v) => v.vertexId === ids[0]);
  let d = 0;
  for (let i = start; d < reach.before; ) {
    const j = (i + vertices.length - 1) % vertices.length;
    if (selected.has(vertices[j]!.vertexId)) break;
    d += dist(vertices[i]!.pointMm, vertices[j]!.pointMm);
    if (d < reach.before) before.add(vertices[j]!.vertexId);
    i = j;
  }
  const offsets = weights.map(({ vertexId, dx }) => {
    const n = normals.get(vertexId) ?? (before.has(vertexId) ? first : last);
    return { vertexId, dx: n.x * amount * dx, dy: n.y * amount * dx };
  });
  const byId = new Map(offsets.map((o) => [o.vertexId, o]));
  for (const [i, v] of vertices.entries()) {
    const w = vertices[(i + 1) % vertices.length]!;
    if (!selected.has(v.vertexId) || !selected.has(w.vertexId)) continue;
    const a = byId.get(v.vertexId)!,
      b = byId.get(w.vertexId)!;
    const x = w.pointMm.x - v.pointMm.x,
      y = w.pointMm.y - v.pointMm.y;
    if (x * (x + b.dx - a.dx) + y * (y + b.dy - a.dy) <= 0)
      throw new Error('Reduce the offset to keep the curve from folding.');
  }
  return contourMove(offsets);
}

export function stitchingRun(stations: readonly Station[], sewing?: readonly ShirtPoint[]) {
  if (!sewing || stations.length < 2) return;
  try {
    return (
      pathOf(
        mapCutSpanToSewing({ cutStations: stations.map((v) => v.pointMm), sewingContour: sewing })
          .sewingPath,
        false,
      ) ?? undefined
    );
  } catch {
    return;
  }
}

export function locateOnRun(
  vertices: readonly Pick<Station, 'pointMm'>[],
  stations: readonly Pick<Station, 'pointMm'>[],
  path: Path,
  fromEnd: boolean,
  mm: number,
) {
  if (!Number.isFinite(mm) || mm < 0 || mm > path.total + 1e-7 || stations.length < 2) return;
  const s = fromEnd ? path.total - mm : mm;
  const point = pointAt(path, s);
  const shown = path.pts.filter((_, i) => (fromEnd ? path.cum[i]! > s : path.cum[i]! < s));
  const trace = [...(fromEnd ? shown.reverse() : shown), point];
  let best: { index: number; ratio: number; dist: number; cut: ShirtPoint } | undefined;
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]!,
      b = stations[i]!;
    const foot = footOnSegment(point, a.pointMm, b.pointMm);
    if (!best || foot.d < best.dist)
      best = {
        index: vertices.indexOf(a),
        ratio: foot.t,
        dist: foot.d,
        cut: {
          x: a.pointMm.x + (b.pointMm.x - a.pointMm.x) * foot.t,
          y: a.pointMm.y + (b.pointMm.y - a.pointMm.y) * foot.t,
        },
      };
  }
  if (!best || best.index < 0) return;
  // With a varying allowance the nearest cut point may project to a different
  // station on the stitch line. Intersect the normal at the measured station,
  // then check the return projection. Never guess between two intersections.
  const miss = Math.abs(project(path, best.cut).s - s);
  if (best.dist > 1e-6 && miss > 1e-6) {
    const j = path.cum.findIndex((d) => d > s);
    if (j > 0 && s > path.cum[j - 1]! + 1e-6 && path.cum[j]! > s + 1e-6) {
      const start = path.pts[j - 1]!,
        end = path.pts[j]!;
      const offset = (p: ShirtPoint) =>
        (p.x - point.x) * (end.x - start.x) + (p.y - point.y) * (end.y - start.y);
      let candidate: typeof best | undefined;
      for (let i = 1; i < stations.length; i++) {
        const a = stations[i - 1]!,
          b = stations[i]!;
        const u = offset(a.pointMm),
          v = offset(b.pointMm);
        if (u * v > 0) continue;
        if (Math.abs(u - v) < 1e-10) return { ...best, point, trace, precise: false, miss };
        const ratio = u / (u - v);
        const cut = lerp(a.pointMm, b.pointMm, ratio);
        if (Math.abs(project(path, cut).s - s) > 1e-6) continue;
        const index = vertices.indexOf(a);
        if (index < 0 || (candidate && dist(candidate.cut, cut) > 1e-6))
          return { ...best, point, trace, precise: false, miss };
        candidate = { index, ratio, cut, dist: dist(point, cut) };
      }
      // Do not jump across a concave cut to a remote branch of the same run.
      if (candidate && candidate.dist <= Math.hypot(best.dist, miss) * 1.01)
        return { ...candidate, point, trace, precise: true, miss: 0 };
    }
  }
  return { ...best, point, trace, precise: miss < 0.1, miss };
}
