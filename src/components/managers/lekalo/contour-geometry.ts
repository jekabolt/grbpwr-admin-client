import type { ShirtPoint } from './fixture';
import type { ShirtPieceEdit } from './piece-edits';
import type { WorkspaceOutlineCurve } from './workspace-pieces';
import { edgeLengthSpan, edgeLengthRuns } from './edge-length';
import { dist } from 'lib/grade-map/geom';

export type Station = { vertexId: string; pointMm: ShirtPoint };
export type Offset = { vertexId: string; dx: number; dy: number };
export type ContourMove = ShirtPieceEdit['moves'][number];
export type Reach = { before: number; after: number };
export type Handle = 'startControl' | 'endControl';

export function validOffsets(value: unknown): value is Offset[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (o) =>
        o &&
        typeof o.vertexId === 'string' &&
        o.vertexId &&
        Number.isFinite(o.dx) &&
        Number.isFinite(o.dy),
    ) &&
    new Set(value.map((o) => o.vertexId)).size === value.length
  );
}

// Consecutive shape edits share one material reference. Keep one net vector
// per vertex so a long editing session costs O(vertices), not O(gestures).
export function appendContourMove(edit: ShirtPieceEdit, move: ContourMove): ShirtPieceEdit {
  const prior = edit.moves.at(-1);
  if (
    !prior?.offsets ||
    !move.offsets ||
    !!prior.stitch !== !!move.stitch ||
    prior.allowanceOnly !== move.allowanceOnly
  )
    return { ...edit, moves: [...edit.moves, move] };
  function merge(before: readonly Offset[], after: readonly Offset[]) {
    const offsets = new Map(before.map((o) => [o.vertexId, o]));
    for (const { vertexId, dx, dy } of after) {
      const was = offsets.get(vertexId);
      offsets.set(vertexId, { vertexId, dx: dx + (was?.dx ?? 0), dy: dy + (was?.dy ?? 0) });
    }
    return [...offsets.values()];
  }
  const stitch =
    prior.stitch && move.stitch
      ? { offsets: merge(prior.stitch.offsets, move.stitch.offsets) }
      : undefined;
  return {
    ...edit,
    moves: [
      ...edit.moves.slice(0, -1),
      { ...move, offsets: merge(prior.offsets, move.offsets), stitch },
    ],
  };
}

export function stationDisplacement(
  vertices: readonly Station[],
  offsets: readonly Offset[],
  radius: number,
) {
  const vectors = new Map(offsets.map((o) => [o.vertexId, o]));
  const key = (point: ShirtPoint) => point.x + ',' + point.y;
  const byPosition = new Map<string, ShirtPoint>();
  const samples = vertices.map(({ vertexId, pointMm: p }) => {
    const { dx = 0, dy = 0 } = vectors.get(vertexId) ?? {};
    vectors.delete(vertexId);
    byPosition.set(key(p), { x: p.x + dx, y: p.y + dy });
    return { p, dx, dy };
  });
  if (vectors.size) throw new Error('An edited contour point is missing.');
  // Sewing lines, notches and internal features follow the nearest material
  // segment, including stationary segments across a narrow gap.
  return (point: ShirtPoint) => {
    const exact = byPosition.get(key(point));
    if (exact) return exact;
    let best = radius * radius,
      x = 0,
      y = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i]!,
        b = samples[(i + 1) % samples.length]!;
      const vx = b.p.x - a.p.x,
        vy = b.p.y - a.p.y;
      const px = point.x - a.p.x,
        py = point.y - a.p.y;
      const t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1)));
      const d = (px - t * vx) ** 2 + (py - t * vy) ** 2;
      if (d >= best) continue;
      best = d;
      x = a.dx + t * (b.dx - a.dx);
      y = a.dy + t * (b.dy - a.dy);
    }
    const w = 1 - Math.sqrt(best) / radius;
    const weight = w * w * (3 - 2 * w);
    return { x: point.x + weight * x, y: point.y + weight * y };
  };
}

export function ringDistances(vertices: readonly Station[]) {
  const at = [0];
  for (let i = 0; i < vertices.length; i++)
    at.push(at[i]! + dist(vertices[i]!.pointMm, vertices[(i + 1) % vertices.length]!.pointMm));
  return at;
}

export function zoneLimit(vertices: readonly Station[], start: number, end: number) {
  const at = ringDistances(vertices);
  const remaining = at[start]! - at[end]! + (start <= end ? at.at(-1)! : 0);
  return Math.max(0, remaining / 2);
}

export function alongOutline(
  vertices: readonly Station[],
  index: number,
  direction: number,
  mm: number,
) {
  for (let n = 0; n < vertices.length; n++) {
    const next = (index + direction + vertices.length) % vertices.length;
    const a = vertices[index]!.pointMm,
      b = vertices[next]!.pointMm,
      d = dist(a, b);
    if (mm <= d) {
      const f = mm / (d || 1);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    mm -= d;
    index = next;
  }
  return vertices[index]!.pointMm;
}

// Positive distances point out of the pattern, regardless of DXF winding.
export function outwardNormal(vertices: readonly Station[], index: number, edge: boolean) {
  const count = vertices.length;
  const a = vertices[edge ? index : (index + count - 1) % count]!.pointMm;
  const b = vertices[(index + 1) % count]!.pointMm;
  const length = dist(a, b);
  if (!length) return;
  const area = vertices.reduce((sum, { pointMm: p }, i) => {
    const q = vertices[(i + 1) % count]!.pointMm;
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  const k = (area < 0 ? 1 : -1) / length;
  return { x: (a.y - b.y) * k, y: (b.x - a.x) * k };
}

export function normalDelta(a: ShirtPoint, b: ShirtPoint, delta: ShirtPoint) {
  const d = dist(a, b);
  if (!d) return delta;
  const x = (a.y - b.y) / d,
    y = (b.x - a.x) / d;
  const amount = delta.x * x + delta.y * y;
  return { x: x * amount, y: y * amount };
}

export function contourMove(offsets: Offset[]): ContourMove {
  return { vertexId: offsets[0]!.vertexId, offsets, radius: 34, dx: 0, dy: 0 };
}

export function moveStations(
  vertices: readonly Station[],
  ids: readonly string[],
  delta: ShirtPoint,
  reach: Reach,
) {
  const active = new Set(ids);
  if (!active.size || active.size >= vertices.length)
    throw new Error('Leave at least one outline point fixed.');
  const weights = vertices.map((v) => (active.has(v.vertexId) ? 1 : 0)) as number[];
  const count = weights.length;
  for (let i = 0; i < count; i++) {
    if (!active.has(vertices[i]!.vertexId)) continue;
    for (const dir of [-1, 1]) {
      const limit = dir === 1 ? reach.after : reach.before;
      let j = i,
        d = 0;
      while (d < limit) {
        const k = (j + dir + count) % count;
        if (active.has(vertices[k]!.vertexId)) break;
        d += dist(vertices[j]!.pointMm, vertices[k]!.pointMm);
        const t = Math.max(0, 1 - d / limit);
        weights[k] = Math.max(weights[k]!, t * t * (3 - 2 * t));
        j = k;
      }
    }
  }
  return contourMove(
    vertices.flatMap(({ vertexId }, i) =>
      weights[i] ? [{ vertexId, dx: delta.x * weights[i]!, dy: delta.y * weights[i]! }] : [],
    ),
  );
}

export function constrainHandle(anchor: ShirtPoint, control: ShirtPoint, to: ShirtPoint) {
  const n = dist(anchor, control) || 1;
  const x = (control.x - anchor.x) / n,
    y = (control.y - anchor.y) / n;
  const projection = Math.max(0.1, (to.x - anchor.x) * x + (to.y - anchor.y) * y);
  return { x: anchor.x + x * projection, y: anchor.y + y * projection };
}

export function oppositeHandle(anchor: ShirtPoint, control: ShirtPoint, other: ShirtPoint) {
  const scale = dist(anchor, other) / (dist(anchor, control) || 1);
  return {
    x: anchor.x + (anchor.x - control.x) * scale,
    y: anchor.y + (anchor.y - control.y) * scale,
  };
}

// Preserve DXF sample residuals. Native splits retain their material parameters.
export function handleMove(
  vertices: readonly (Station & { normalizedArc: number })[],
  edits: readonly { curve: WorkspaceOutlineCurve; handle: Handle; to: ShirtPoint }[],
  native: boolean,
) {
  const all = new Map<string, Offset>();
  for (const { curve, handle, to } of edits) {
    const stations = edgeLengthSpan(vertices, curve.startId, curve.endId);
    if (!stations || stations.length < 3) throw new Error('This edge has no curve points.');
    const start = stations[0]!.normalizedArc;
    const at = (i: number) => {
      const a = stations[i]!.normalizedArc;
      return a - start + (a < start ? 1 : 0);
    };
    const span = at(stations.length - 1);
    for (let i = 1; i < stations.length - 1; i++) {
      const t = native ? curve.parameters?.[i] ?? i / (stations.length - 1) : at(i) / span;
      const weight = 3 * t * (1 - t) * (handle === 'startControl' ? 1 - t : t);
      const { vertexId } = stations[i]!;
      const prior = all.get(vertexId);
      all.set(vertexId, {
        vertexId,
        dx: (prior?.dx ?? 0) + weight * (to.x - curve[handle].x),
        dy: (prior?.dy ?? 0) + weight * (to.y - curve[handle].y),
      });
    }
  }
  return contourMove([...all.values()]);
}

// A station explicitly added on a straight or curved run is also a new
// construction endpoint. Keep the two spans separately selectable.
export function contourRuns(
  vertices: readonly Station[],
  curves: readonly WorkspaceOutlineCurve[],
) {
  const result = new Map(edgeLengthRuns(vertices, curves));
  for (let i = 0; i < vertices.length; i++) {
    const id = vertices[i]!.vertexId;
    if (!id.includes(':point:')) continue;
    const run = result.get(i);
    if (!run || id === run.startId) continue;
    const start = vertices.findIndex((v) => v.vertexId === run.startId);
    const end = vertices.findIndex((v) => v.vertexId === run.endId);
    let split = false;
    for (let j = start; j !== end; j = (j + 1) % vertices.length) {
      if (j === i) split = true;
      result.set(
        j,
        split ? { startId: id, endId: run.endId } : { startId: run.startId, endId: id },
      );
    }
  }
  return result;
}

// A visual hint after validation has rejected a draft. Only mark an actual crossing,
// not a shared corner, collinear overlap or an arbitrary nearest vertex.
export function contourCrossing(points: readonly ShirtPoint[]) {
  const edges = points
    .map((a, i) => {
      const b = points[(i + 1) % points.length]!;
      return {
        a,
        b,
        left: Math.min(a.x, b.x),
        right: Math.max(a.x, b.x),
        bottom: Math.min(a.y, b.y),
        top: Math.max(a.y, b.y),
      };
    })
    .sort((a, b) => a.left - b.left);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    for (let j = i + 1; j < edges.length; j++) {
      const other = edges[j]!;
      if (other.left > e.right) break;
      if (other.top < e.bottom || other.bottom > e.top) continue;
      const dx = e.b.x - e.a.x,
        dy = e.b.y - e.a.y;
      const vx = other.b.x - other.a.x,
        vy = other.b.y - other.a.y;
      const det = dx * vy - dy * vx;
      if (Math.abs(det) < 1e-10) continue;
      const x = other.a.x - e.a.x,
        y = other.a.y - e.a.y;
      const t = (x * vy - y * vx) / det,
        u = (x * dy - y * dx) / det;
      if (t > 1e-8 && t < 1 - 1e-8 && u > 1e-8 && u < 1 - 1e-8)
        return {
          at: { x: e.a.x + t * dx, y: e.a.y + t * dy },
          lines: [
            [e.a, e.b],
            [other.a, other.b],
          ],
        };
    }
  }
}
