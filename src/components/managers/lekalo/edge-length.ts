import { edgeRunsOf, polylineLength } from 'lib/fusing-dxf/edge-runs';
import {
  ringSelfIntersects,
  ringsOverlap,
  ringStrictlyInside,
} from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import type { ShirtPoint } from './fixture';

export type EdgeLengthAnchor = 'start' | 'end' | 'center';
export type EdgeLengthAdjustment = {
  scale: number;
  anchor: EdgeLengthAnchor;
  lockNeighbors?: true;
};

type BoundaryVertex = { vertexId: string; pointMm: ShirtPoint };
type EdgeAnchors = { startId: string; endId: string };

export function assertEdgeLengthHoles(
  outline: readonly ShirtPoint[],
  holes: readonly (readonly ShirtPoint[])[],
) {
  for (const [index, ring] of holes.entries()) {
    if (
      !ringStrictlyInside(ring, outline) ||
      ringSelfIntersects(ring) ||
      holes.slice(0, index).some((other) => ringsOverlap(ring, other))
    )
      throw new Error('Use a smaller length change to keep cut-outs inside the piece and apart.');
  }
}

export function edgeLengthSpan<T extends BoundaryVertex>(
  vertices: readonly T[],
  startId: string,
  endId: string,
): T[] | undefined {
  const start = vertices.findIndex(({ vertexId }) => vertexId === startId);
  const end = vertices.findIndex(({ vertexId }) => vertexId === endId);
  if (start < 0 || end < 0 || start === end) return;
  return start < end
    ? vertices.slice(start, end + 1)
    : [...vertices.slice(start), ...vertices.slice(0, end + 1)];
}

export function edgeLengthRuns(
  vertices: readonly BoundaryVertex[],
  curves: readonly EdgeAnchors[] = [],
): ReadonlyMap<number, EdgeAnchors> {
  const count = vertices.length;
  const result = new Map<number, EdgeAnchors>();
  for (const run of edgeRunsOf(
    vertices.map(({ pointMm, vertexId }) => ({ ...pointMm, vertexId })),
  )) {
    if (run.closed) continue;
    const anchors = { startId: run.points[0]!.vertexId, endId: run.points.at(-1)!.vertexId };
    for (const index of run.segmentIndices) result.set(index, anchors);
  }
  // Authored Bézier edges already have unambiguous endpoints, even at a tight turn.
  for (const anchors of curves) {
    const start = vertices.findIndex(({ vertexId }) => vertexId === anchors.startId);
    const end = vertices.findIndex(({ vertexId }) => vertexId === anchors.endId);
    if (start < 0 || end < 0 || start === end) continue;
    for (let index = start; index !== end; index = (index + 1) % count) result.set(index, anchors);
  }
  return result;
}

export function edgeLengthGeometry(
  points: readonly ShirtPoint[],
  adjustment: EdgeLengthAdjustment,
) {
  if (points.length < 2) throw new Error('Choose an open edge with two distinct ends.');
  const currentLength = polylineLength(points);
  const start = points[0]!;
  const end = points.at(-1)!;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-8 || currentLength < 1e-8)
    throw new Error('Choose an open edge with two distinct ends.');
  const pivot =
    adjustment.anchor === 'start'
      ? start
      : adjustment.anchor === 'end'
        ? end
        : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const vx = dx / chord;
  const vy = dy / chord;
  const straight =
    Math.abs(currentLength - chord) < 1e-8 &&
    points.every(({ x, y }) => Math.abs((x - start.x) * vy - (y - start.y) * vx) < 1e-8);
  const change = adjustment.scale - 1;
  function resize(point: ShirtPoint, weight = 1): ShirtPoint {
    const x = point.x - pivot.x;
    const y = point.y - pivot.y;
    const distance = x * vx + y * vy;
    return {
      x: point.x + weight * change * (straight ? vx * distance : x),
      y: point.y + weight * change * (straight ? vy * distance : y),
    };
  }
  return { resize, straight };
}

export function edgeLengthDisplacement(
  boundary: readonly BoundaryVertex[],
  startId: string,
  endId: string,
  adjustment: EdgeLengthAdjustment,
  radius: number,
) {
  const selected = edgeLengthSpan(boundary, startId, endId);
  if (!selected) throw new Error('The contour edge is no longer available.');
  const points = selected.map(({ pointMm }) => pointMm);
  const { resize, straight } = edgeLengthGeometry(points, adjustment);
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const left = Math.min(...xs) - radius;
  const right = Math.max(...xs) + radius;
  const bottom = Math.min(...ys) - radius;
  const top = Math.max(...ys) + radius;
  const keys = new Set(adjustment.lockNeighbors ? selected.map(({ vertexId }) => vertexId) : []);
  const byCoordinate = ({ x, y }: ShirtPoint) => `${x},${y}`;
  const locked = new Set(
    adjustment.lockNeighbors
      ? boundary.flatMap(({ vertexId, pointMm }) =>
          keys.has(vertexId) ? [] : [byCoordinate(pointMm)],
        )
      : [],
  );
  return (point: ShirtPoint) => {
    if (
      point.x < left ||
      point.x > right ||
      point.y < bottom ||
      point.y > top ||
      (locked.size > 0 && locked.has(byCoordinate(point)))
    )
      return point;
    let distance = radius;
    if (straight) distance = footOnSegment(point, points[0]!, points.at(-1)!).d;
    else
      for (let index = 1; index < points.length; index += 1) {
        distance = Math.min(distance, footOnSegment(point, points[index - 1]!, points[index]!).d);
        if (distance < 1e-8) break;
      }
    if (distance >= radius) return point;
    const t = 1 - distance / radius;
    return resize(point, t * t * (3 - 2 * t));
  };
}
