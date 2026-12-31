import { inside } from './grading/containment';
import { z } from 'zod';
import { edgeRunsOf, pointOnEdgeRun } from 'lib/fusing-dxf/edge-runs';
import { distanceToPolyline, mod, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { allowanceFoldback } from 'components/managers/lekalo/vendor/lib/pattern-import/manifest/authored-allowance-corner';
import { ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { MITER_LIMIT, offsetContour } from 'lib/pattern-import/semantics/offset';
import type { CadTableNotch } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { closestOnPolyline, signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { projectEdgeFinishes, type AllowanceJoin } from './edge-finishing';

const width = z.number().min(0).max(100);
const station = z.string().min(1);
const span = z.object({ from: station, to: station });
const corner = z.enum(['mitre', 'square', 'clip', 'round', 'foldback-before', 'foldback-after']);
export const allowanceProfileSchema = z.object({
  defaultMm: width,
  edges: z.array(span.extend({ mm: width })),
  corners: z.array(z.object({ at: station, kind: corner })),
  foldEdges: z.array(span).optional(),
});

export type AllowanceProfile = z.infer<typeof allowanceProfileSchema>;
export type AllowanceCorner = z.infer<typeof corner>;
type Station = { vertexId: string; pointMm: ShirtPoint };
type Fold = { a: ShirtPoint; b: ShirtPoint };
export const allowanceCornerNames: Record<AllowanceCorner, string> = {
  mitre: 'Mitre',
  square: 'Square',
  clip: 'Clip',
  round: 'Round',
  'foldback-before': 'Fold back previous edge',
  'foldback-after': 'Fold back next edge',
};

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const minus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const cross = (a: ShirtPoint, b: ShirtPoint) => a.x * b.y - a.y * b.x;
const advance = (p: ShirtPoint, u: ShirtPoint, d: number) => ({ x: p.x + u.x * d, y: p.y + u.y * d });

export function allowanceStations(
  tablePiece: ShirtFixture['tableProjection']['pieces'][number] | undefined,
  vertices: readonly Station[],
  sewing?: readonly ShirtPoint[],
  map: (point: ShirtPoint) => ShirtPoint = (point) => point,
) {
  const ordered = tablePiece?.contours.find(({ role, closed }) => role === 'sewing-boundary' && closed)
    ?.vertices.map(({ vertexId, pointMm }) => ({ vertexId, pointMm: map(pointMm) }));
  if (!sewing) return ordered && ordered.length >= 3 ? ordered : vertices;
  if (ordered?.length === sewing.length && ordered.every(({ pointMm }, i) => distance(pointMm, sewing[i]!) < 1e-6))
    return ordered;
  return sewing.map((pointMm, i) => ({ vertexId: 'stitch:' + i, pointMm }));
}

export function foldSegments(vertices: readonly Station[], fold?: Fold) {
  if (!fold || distance(fold.a, fold.b) < 0.1) return [];
  const delta = minus(fold.b, fold.a);
  const lineDistance = (p: ShirtPoint) => cross(delta, minus(p, fold.a)) / Math.hypot(delta.x, delta.y);
  const offsets = vertices.map(({ pointMm }) => lineDistance(pointMm));
  if (Math.min(...offsets) < -0.02 && Math.max(...offsets) > 0.02) return [];
  return offsets.flatMap((first, i) => Math.abs(first) < 0.02 &&
    Math.abs(offsets[(i + 1) % offsets.length]!) < 0.02 ? [i] : []);
}

export function allowanceLayout(vertices: readonly Station[], fold?: Fold) {
  const points = vertices.map(({ pointMm }) => pointMm);
  const folds = new Set(foldSegments(vertices, fold));
  const edges = edgeRunsOf(vertices.map(({ vertexId, pointMm }) => ({ ...pointMm, vertexId })))
    .map((run) => ({
      ...run,
      from: run.points[0]!.vertexId,
      to: run.points.at(-1)!.vertexId,
      onFold: run.segmentIndices.every((i) => folds.has(i)),
    }));
  const hand = Math.sign(signedArea(points));
  const corners = edges.length < 2 ? [] : edges.map((edge, i) => {
    const index = edge.segmentIndices[0]!;
    const p = points[index]!;
    const previous = points[(index + points.length - 1) % points.length]!;
    const next = points[(index + 1) % points.length]!;
    const turn = cross(minus(p, previous), minus(next, p)) * hand;
    return {
      at: edge.from,
      point: p,
      index,
      before: edges[(i + edges.length - 1) % edges.length]!,
      after: edge,
      editable: turn > 1e-6 && !folds.has(index) && !folds.has((index + points.length - 1) % points.length),
    };
  });
  const foldEdges = [...folds].map((i) => ({
    from: vertices[i]!.vertexId,
    to: vertices[(i + 1) % vertices.length]!.vertexId,
  }));
  return { vertices, points, edges, corners, foldEdges };
}

export function initialAllowanceProfile(
  layout: ReturnType<typeof allowanceLayout>, defaultMm: number | undefined, importedCut?: readonly ShirtPoint[],
): AllowanceProfile {
  const measured = importedCut && layout.edges.filter(({ onFold }) => !onFold).map((edge) => {
    const samples = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) =>
      distanceToPolyline(pointOnEdgeRun(edge, edge.length * t).point, importedCut, true)).sort((a, b) => a - b);
    return { from: edge.from, to: edge.to, mm: Math.min(100, Math.round(samples[2]! * 10) / 10) };
  });
  const widths = measured?.map(({ mm }) => mm).sort((a, b) => a - b);
  const standard = defaultMm ?? widths?.[Math.floor((widths?.length ?? 0) / 2)] ?? 0;
  return { defaultMm: standard, edges: measured?.filter(({ mm }) => Math.abs(mm - standard) >= 0.2) ?? [], corners: [] };
}

export function edgeAllowanceWidth(profile: AllowanceProfile, edge: ReturnType<typeof allowanceLayout>['edges'][number]) {
  if (edge.onFold) return 0;
  return profile.edges.find(({ from, to }) => from === edge.from && to === edge.to)?.mm ?? profile.defaultMm;
}

export function allowanceCornerOptions(before: number, after: number): AllowanceCorner[] {
  if (Math.min(before, after) <= 0.001) return [];
  return [
    'mitre', 'square', 'clip',
    ...(Math.abs(before - after) <= 1e-6 ? ['round' as const] : []),
    'foldback-before', 'foldback-after',
  ];
}

export function allowanceJoinPoints({ a, previous, current, hand, mitre, turn }: AllowanceJoin, kind?: AllowanceCorner) {
  const { width: before, end: start, unit: incoming } = previous;
  const { width: after, offset: end, unit: outgoing } = current;
  const max = Math.max(before, after);
  const reach = distance(a, mitre);
  // A step between two widths on nearly parallel runs has a remote line
  // intersection, even for an inward turn. Keep the step at the station.
  if (!kind && Math.abs(before - after) > 1e-6 && dot(incoming, outgoing) > 0 &&
    reach > MITER_LIMIT * max) return [start, end];
  if (turn <= 1e-8 || Math.min(before, after) <= 0.001) {
    if (kind) throw new Error('Choose Automatic where the outline turns inward or touches a zero-width edge.');
    return turn > 0 && reach > 5 * Math.max(1, max) ? [start, end] : [mitre];
  }
  if (!kind && reach <= MITER_LIMIT * max) return [mitre];
  if (kind === 'mitre') {
    if (reach > 5 * max) throw new Error('This mitre extends too far. Choose Square or Clip.');
    return [mitre];
  }
  if (kind === 'clip') return [start, end];
  if (kind === 'round') {
    if (Math.abs(before - after) > 1e-6) throw new Error('Round needs equal widths on both sides.');
    const angle = Math.atan2(start.y - a.y, start.x - a.x);
    const sweep = Math.atan2(cross(incoming, outgoing), dot(incoming, outgoing));
    const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (2 * Math.acos(1 - Math.min(0.01 / before, 0.5)))));
    return Array.from({ length: steps + 1 }, (_, i) =>
      advance(a, { x: Math.cos(angle + sweep * i / steps), y: Math.sin(angle + sweep * i / steps) }, before));
  }
  if (kind?.startsWith('foldback-')) {
    const points = allowanceFoldback(a, { at: start, along: incoming }, { at: end, along: outgoing },
      max, kind === 'foldback-before');
    if (!points) throw new Error('This corner cannot fold back at these widths.');
    return points;
  }
  const bisector = { x: (incoming.y + outgoing.y) * hand, y: -(incoming.x + outgoing.x) * hand };
  const n = Math.hypot(bisector.x, bisector.y);
  if (n < 1e-8) return [start, end];
  const axis = { x: bisector.x / n, y: bisector.y / n };
  const limit = kind === 'square' ? Math.min(max, dot(minus(mitre, a), axis) * 0.97) : MITER_LIMIT * max;
  const cut = (p: ShirtPoint, u: ShirtPoint) => {
    const projection = dot(u, axis);
    return Math.abs(projection) < 1e-8 ? p : advance(p, u, (limit - dot(minus(p, a), axis)) / projection);
  };
  return [cut(start, incoming), cut(end, outgoing)];
}

/** The local cut and stitch paths for a corner before joining them to the full outline. */
export function allowanceCornerSketch(
  layout: ReturnType<typeof allowanceLayout>,
  corner: ReturnType<typeof allowanceLayout>['corners'][number],
  profile: AllowanceProfile,
  kind?: AllowanceCorner,
) {
  const { points } = layout;
  const a = corner.point;
  const before = points[(corner.index + points.length - 1) % points.length]!;
  const after = points[(corner.index + 1) % points.length]!;
  const deltaIn = minus(a, before);
  const deltaOut = minus(after, a);
  const unit = (vector: ShirtPoint) => {
    const length = Math.hypot(vector.x, vector.y);
    return { x: vector.x / length, y: vector.y / length };
  };
  if (Math.min(distance(before, a), distance(after, a)) < 1e-4) return;
  const incoming = unit(deltaIn), outgoing = unit(deltaOut);
  const determinant = cross(incoming, outgoing);
  if (Math.abs(determinant) < 1e-8) return;
  const hand = Math.sign(signedArea(points));
  const widthBefore = edgeAllowanceWidth(profile, corner.before);
  const widthAfter = edgeAllowanceWidth(profile, corner.after);
  const extent = Math.max(widthBefore, widthAfter, 1) * 2.8;
  const from = advance(a, incoming, -extent);
  const to = advance(a, outgoing, extent);
  const start = advance(a, { x: incoming.y * hand, y: -incoming.x * hand }, widthBefore);
  const end = advance(a, { x: outgoing.y * hand, y: -outgoing.x * hand }, widthAfter);
  const first = advance(start, incoming, -extent);
  const last = advance(end, outgoing, extent);
  const mitre = advance(start, incoming, cross(minus(end, start), outgoing) / determinant);
  try {
    const join = allowanceJoinPoints({
      a, hand, mitre, turn: determinant * hand,
      previous: { a: from, id: corner.before.from, unit: incoming, width: widthBefore, offset: first, end: start },
      current: { a, id: corner.at, unit: outgoing, width: widthAfter, offset: end, end: last },
    }, kind);
    return { stitch: [from, a, to], cut: [first, ...join, last] };
  } catch {
    return undefined;
  }
}

export function allowanceWidths(vertices: readonly Station[], profile: AllowanceProfile, activeFold: readonly number[]) {
  const indices = new Map(vertices.map(({ vertexId }, i) => [vertexId, i]));
  const widths = vertices.map(() => profile.defaultMm);
  const used = new Set<number>();
  const spanIndices = ({ from, to }: { from: string; to: string }) => {
    const start = indices.get(from), stop = indices.get(to);
    if (start === undefined || stop === undefined) throw new Error('An allowance refers to an edge that was removed.');
    const result = [];
    let i = start;
    do {
      result.push(i);
      i = (i + 1) % vertices.length;
    } while (i !== stop);
    return result;
  };
  for (const edge of profile.edges) {
    for (const i of spanIndices(edge)) {
      if (used.has(i)) throw new Error('Use one allowance width per edge.');
      used.add(i);
      widths[i] = edge.mm;
    }
  }
  for (const i of [...activeFold, ...(profile.foldEdges?.flatMap(spanIndices) ?? [])])
    widths[i] = 0;
  return { indices, widths, own: used };
}

export function allowanceCornerWidths(
  layout: ReturnType<typeof allowanceLayout>,
  corner: ReturnType<typeof allowanceLayout>['corners'][number],
  profile: AllowanceProfile,
) {
  const { widths } = allowanceWidths(layout.vertices,
    { ...profile, foldEdges: [...layout.foldEdges, ...profile.foldEdges ?? []] }, []);
  const previous = (corner.index + widths.length - 1) % widths.length;
  return { before: widths[previous]!, after: widths[corner.index]! };
}

export function projectAllowance(
  vertices: readonly Station[],
  profile: AllowanceProfile,
  fold?: Fold,
) {
  const activeFold = foldSegments(vertices, fold);
  const sewing = vertices.map(({ pointMm }) => pointMm);
  if (
    !profile.edges.length &&
    !profile.corners.length &&
    !activeFold.length &&
    !profile.foldEdges?.length
  ) {
    if (!profile.defaultMm) return { cut: sewing, sewing };
    const offset = offsetContour(sewing, profile.defaultMm);
    if (!offset.report.ok || !ringStrictlyInside(sewing, offset.pts))
      throw new Error('The width must form one cut outline around the stitch line.');
    return { cut: offset.pts, sewing };
  }
  const { indices, widths } = allowanceWidths(vertices, profile, activeFold);
  const kinds = new Map(profile.corners.map(({ at, kind }) => [at, kind]));
  if (kinds.size !== profile.corners.length || [...kinds.keys()].some((at) => !indices.has(at)))
    throw new Error('An allowance refers to a corner that was removed.');
  // Clipping can leave a simple closed outline while silently cutting off
  // a chosen corner in a narrow recess. Check the actual finished boundary.
  const explicit: ShirtPoint[][] = [];
  const result = projectEdgeFinishes(vertices, profile.defaultMm, [], undefined, {
    widths,
    join: (join) => {
      const kind = kinds.get(join.current.id);
      const points = allowanceJoinPoints(join, kind);
      if (kind) {
        kinds.delete(join.current.id);
        explicit.push(points);
      }
      return points;
    },
  });
  if (kinds.size) throw new Error('An allowance corner is too small to edit.');
  for (const join of explicit) {
    for (const [i, point] of join.entries()) {
      const prev = join[i - 1];
      if (
        distanceToPolyline(point, result.cut, true) > 0.02 ||
        (prev &&
          distanceToPolyline(advance(prev, minus(point, prev), 0.5), result.cut, true) > 0.02)
      )
        throw Error('The cut would trim this corner. Reduce the width or change the corner.');
    }
  }
  return result;
}

/** Take an existing directed edge to the cut outline rebuilt from its sewing line. */
export function allowanceCutSpan(
  source: readonly ShirtPoint[],
  sourceRing: readonly ShirtPoint[],
  stations: readonly Station[],
  cut: readonly ShirtPoint[],
  profile: AllowanceProfile,
  fold?: Fold,
) {
  const sewing = stations.map(({ pointMm }) => pointMm);
  const cutPath = pathOf(cut, true);
  const sourcePath = pathOf(source, false);
  if (!cutPath || !sourcePath || stations.length < 3) return;
  const { widths } = allowanceWidths(stations, profile, foldSegments(stations, fold));
  const hand = Math.sign(signedArea(sewing));
  const direction = Math.sign(signedArea(sourceRing));
  if (!hand || !direction) return;
  const corners = new Map(profile.corners.map(({ at, kind }) => [at, kind]));
  const count = sewing.length;
  const edges = sewing.map((a, index) => {
    const b = sewing[(index + 1) % count]!;
    const size = distance(a, b);
    const width = widths[index]!;
    const delta = minus(b, a);
    const unit = size > 1e-8 ? { x: delta.x / size, y: delta.y / size } : { x: 0, y: 0 };
    const normal = { x: unit.y * hand, y: -unit.x * hand };
    return { id: stations[index]!.vertexId, a, unit, width, normal,
      offset: advance(a, normal, width), end: advance(b, normal, width) };
  });

  function anchor(sourcePoint: ShirtPoint, begins: boolean) {
    const { seg, q } = closestOnPolyline(sourcePoint, sewing, true);
    const next = (seg + 1) % count;
    const corner = distance(q, sewing[seg]!) <= 1e-6 ? seg
      : distance(q, sewing[next]!) <= 1e-6 ? next : undefined;
    if (corner === undefined) {
      const edge = edges[seg]!;
      return advance(q, edge.normal, edge.width);
    }
    const previous = edges[(corner + count - 1) % count]!;
    const current = edges[corner]!;
    const determinant = cross(previous.unit, current.unit);
    const towardNext = begins === (direction === hand);
    if (Math.abs(determinant) <= 1e-8) return towardNext ? current.offset : previous.end;
    const mitre = advance(previous.offset, previous.unit,
      cross(minus(current.offset, previous.offset), current.unit) / determinant);
    const points = allowanceJoinPoints({
      a: current.a, previous, current, hand, mitre, turn: determinant * hand,
    }, corners.get(current.id));
    return towardNext ? points.at(-1)! : points[0]!;
  }

  const from = project(cutPath, anchor(source[0]!, true)).s;
  const to = project(cutPath, anchor(source.at(-1)!, false)).s;
  const length = mod(direction * (to - from), cutPath.total);
  if (length <= 1e-6 || cutPath.total - length <= 1e-6) return;
  const middle = project(cutPath, anchor(pointAt(sourcePath, sourcePath.total / 2), true)).s;
  const middleOffset = mod(direction * (middle - from), cutPath.total);
  if (middleOffset > length + 0.5 && cutPath.total - middleOffset > 0.5) return;
  const knots = cutPath.cum.slice(0, -1)
    .map((at) => mod(direction * (at - from), cutPath.total))
    .filter((at) => at > 1e-6 && at < length - 1e-6)
    .sort((a, b) => a - b);
  return [0, ...knots, length].map((at) => pointAt(cutPath, from + direction * at));
}

/** Carry a boundary mark out with the cut while retaining its original sewing correspondence. */
export function moveAllowanceNotch(
  notch: CadTableNotch,
  originalCut: readonly ShirtPoint[],
  sewing: readonly ShirtPoint[],
  cut: readonly ShirtPoint[],
): CadTableNotch {
  const net = closestOnPolyline(notch.at, sewing, true);
  const original = closestOnPolyline(notch.at, originalCut, true);
  if (Math.min(net.d, original.d) > 0.75) return notch;
  const saved = notch.seamSourceAt && closestOnPolyline(notch.seamSourceAt, sewing, true);
  const station = saved && saved.d < 0.001 ? saved : net;
  const target = allowanceCutPoint(station, sewing, cut);
  if (!target) throw Error('Cannot place the notch on its cutting edge. Check the allowance here.');
  return translateNotch(notch, target, station.q);
}

// A drawn slit can be authored on the net pattern before the final hem or
// zipper is built. Keep its sewing station and translate the whole stroke.
// Never infer intent for an imported mark, a group or a point between layers.
export function bindStitchNotch(
  notch: CadTableNotch,
  sewing: readonly ShirtPoint[],
  cut: readonly ShirtPoint[],
): CadTableNotch {
  if (
    notch.origin !== 'operator' || notch.authoredGroup || sewing.length < 3 || cut.length < 3 ||
    closestOnPolyline(notch.at, cut, true).d < 0.001
  ) return notch;
  const station = closestOnPolyline(notch.at, sewing, true);
  if (station.d > 0.001) return notch;
  const target = allowanceCutPoint(station, sewing, cut);
  return target ? translateNotch(notch, target) : notch;
}

function translateNotch(notch: CadTableNotch, target: ShirtPoint, station = notch.at): CadTableNotch {
  const delta = minus(target, notch.at);
  return {
    ...notch,
    at: target,
    seamSourceAt: station,
    seg: [advance(notch.seg[0], delta, 1), advance(notch.seg[1], delta, 1)],
  };
}

/** First outward intersection. A graded notch must not fall back to another edge. */
export function allowanceCutPoint(
  net: { seg: number; q: ShirtPoint },
  sewing: readonly ShirtPoint[],
  cut: readonly ShirtPoint[],
) {
  const a = sewing[net.seg]!,
    b = sewing[(net.seg + 1) % sewing.length]!;
  const vector = minus(b, a);
  const hand = Math.sign(signedArea(sewing));
  const outward = { x: hand * vector.y, y: -hand * vector.x };
  return firstAllowanceHit(net.q, outward, cut);
}

export function firstAllowanceHit(
  origin: ShirtPoint,
  outward: ShirtPoint,
  cut: readonly ShirtPoint[],
) {
  // Measure ray parameters in millimetres. A tolerance in multiples of
  // the source edge would let a long seam hit a point behind the notch.
  const norm = Math.hypot(outward.x, outward.y);
  if (!(norm > 0) || !Number.isFinite(norm) || cut.length < 3 || !inside(origin, cut, 1e-6)) return;
  const ray = { x: outward.x / norm, y: outward.y / norm };
  const boundary = closestOnPolyline(origin, cut, true);
  if (boundary.d <= 1e-6) return boundary.q;
  let target: ShirtPoint | undefined;
  let gap = Infinity;
  for (const [i, start] of cut.entries()) {
    const delta = minus(cut[(i + 1) % cut.length]!, start);
    const extent = Math.hypot(delta.x, delta.y);
    const determinant = cross(ray, delta);
    if (!extent || Math.abs(determinant) <= 1e-12 * extent) continue;
    const relative = minus(start, origin);
    const t = cross(relative, delta) / determinant;
    const s = cross(relative, ray) / determinant;
    if (t < 0 || s * extent < -1e-7 || (s - 1) * extent > 1e-7 || t >= gap) continue;
    gap = t;
    target = advance(start, delta, Math.max(0, Math.min(1, s)));
  }
  return target;
}
