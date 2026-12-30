import { dist, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { assertPatternOutline } from '../workspace-pieces';
import type { CurveInfluence } from './document';

// Each size has its own vertex sequence. Binding an anchor is an explicit
// operation, even when two outlines happen to have the same vertex count.
export type BoundOutline = Readonly<{
  outline: readonly ShirtPoint[];
  vertices: readonly string[];
  bindings: ReadonlyMap<string, string>;
}>;

export function anchorIndices(contour: BoundOutline) {
  const { outline, vertices, bindings } = contour;
  const byVertex = new Map(vertices.map((id, i) => [id, i]));
  if (vertices.length !== outline.length || byVertex.size !== vertices.length || byVertex.has('')) {
    throw new Error('Review the changed outline before grading.');
  }
  const indices = new Map<string, number>();
  const occupied = new Set<number>();
  for (const [key, vertex] of bindings) {
    const index = byVertex.get(vertex);
    if (index === undefined || occupied.has(index) || !key)
      throw new Error('Review the grade point bindings.');
    indices.set(key, index);
    occupied.add(index);
  }
  return indices;
}

export function gradeAnchors(contour: BoundOutline) {
  return new Map([...anchorIndices(contour)].map(([key, index]) => [key, contour.outline[index]]));
}

export function adjacentGradeArcs(contour: BoundOutline, pointId: string) {
  const { outline } = contour;
  const positions = anchorIndices(contour);
  const start = positions.get(pointId);
  if (start === undefined) throw new Error('Match the point on this outline.');
  if (positions.size < 2) throw new Error('Set a second grade point to limit this move.');
  const at = new Map([...positions].map(([key, i]) => [i, key]));
  function walk(direction: number, index: number) {
    const stations: { index: number; mm: number }[] = [];
    let mm = 0;
    for (let n = 0; n < outline.length; n++) {
      const next = (index + direction + outline.length) % outline.length;
      mm += dist(outline[index], outline[next]);
      const id = at.get(next);
      if (id !== undefined) {
        if (!Number.isFinite(mm) || mm <= 1e-8) throw new Error('Choose distinct grade points.');
        return { id, mm, stations };
      }
      stations.push({ index: next, mm });
      index = next;
    }
    throw new Error('Missing adjacent grade point.');
  }
  return { start, before: walk(-1, start), after: walk(1, start) };
}

export function orientInfluence(
  outline: readonly ShirtPoint[],
  current?: CurveInfluence,
): CurveInfluence {
  const clockwise = signedArea(outline) < 0;
  if (!current)
    return {
      profile: 'smooth',
      before: { fraction: 1, pin: false },
      after: { fraction: 1, pin: false },
      clockwise,
    };
  return clockwise === current.clockwise
    ? current
    : { ...current, before: current.after, after: current.before, clockwise };
}

type Arc = ReturnType<typeof adjacentGradeArcs>['before'];
export function influenceWeights(
  arc: Arc,
  limit: CurveInfluence['before'],
  profile: CurveInfluence['profile'],
) {
  // On a sampled path locking the tangent means translating the first
  // edge as a whole and leaving the last one at the fixed anchor intact.
  const limitMm = arc.mm * limit.fraction;
  const stations = arc.stations;
  const start = limit.pin ? stations[0]?.mm ?? Infinity : 0;
  const end = limit.pin ? Math.min(limitMm, stations[stations.length - 1]?.mm ?? 0) : limitMm;
  if (limit.pin && end <= start)
    throw new Error(
      'Need two interior vertices and more reach to pin tangents near ' + arc.id + '.',
    );
  if (!Number.isFinite(end) || end < 0 || end > arc.mm)
    throw new Error('Check the influence range.');
  return stations.map(({ index, mm }) => {
    const t = mm >= end ? 1 : mm <= start ? 0 : (mm - start) / (end - start);
    const w =
      profile === 'linear'
        ? 1 - t
        : profile === 'soft'
          ? 1 - t * t * t * (10 + t * (-15 + 6 * t))
          : 1 - t * t * (3 - 2 * t);
    return { index, w: Math.max(0, Math.min(1, w)) };
  });
}

// Preserve the measured shape between the anchors. Only the displacement
// field is interpolated. No resampling, fitting, or nearest-point search.
export function shiftGradeAnchor(
  contour: BoundOutline,
  pointId: string,
  delta: ShirtPoint,
  validate = true,
  reference: readonly ShirtPoint[] = contour.outline,
  influence?: CurveInfluence,
  rigidNeighbor?: string,
) {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y))
    throw new Error('Invalid grade offset.');
  // Use the frozen arc parameters for consecutive edits. Computing weights on
  // the last displaced curve makes a move and its inverse leave a residual.
  const { start, before, after } = adjacentGradeArcs({ ...contour, outline: reference }, pointId);
  if (delta.x === 0 && delta.y === 0) return contour.outline;
  const next = contour.outline.slice();
  function move(i: number, w: number) {
    const p = contour.outline[i];
    next[i] = { x: p.x + delta.x * w, y: p.y + delta.y * w };
  }
  move(start, 1);
  const limits = orientInfluence(reference, influence);
  for (const side of ['before', 'after'] as const) {
    const arc = side === 'before' ? before : after;
    // Both endpoints of an explicitly translated edge use complementary
    // weights, regardless of the falloff chosen on either outside edge.
    const rigid = rigidNeighbor === arc.id;
    for (const { index, w } of influenceWeights(
      arc,
      rigid ? { fraction: 1, pin: false } : limits[side],
      rigid ? 'smooth' : limits.profile,
    )) {
      if (w > 0) move(index, w);
    }
  }
  if (validate) assertGradeOutline(next, contour.outline);
  return next;
}

export function assertGradeOutline(next: readonly ShirtPoint[], prior: readonly ShirtPoint[]) {
  assertPatternOutline(next, prior);
  if (signedArea(next) * signedArea(prior) <= 0)
    throw new Error('Keep the original winding of the outline.');
}
