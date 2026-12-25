import { wsLocal } from 'lib/workspace/storage';
import { seamWalkRange, trimSeamSamples } from './seam-span';
import { z } from 'zod';
import { projectOnRing, ringSelfIntersects, ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { fromPieceFraction } from './pattern-marks';
import { mod, pathOf, pointAt } from 'lib/grade-map/geom';
import { shirtConstructionFeatures, shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { blendDartCut } from './dart-fold';

const id = z.string().min(1).max(200);
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const common = { id, pieceId: id, widthMm: z.number().finite().min(2) };
export const shirtDartsSchema = z.array(z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('edge'), style: z.enum(['take-in', 'keep-edge']),
    startId: id, endId: id, mouth: z.number().gt(0).lt(1), tip: point,
    foldToward: z.enum(['start', 'end']).optional(), blend: z.literal(true).optional(), fixedMouth: z.literal(true).optional() }),
  z.object({ ...common, kind: z.literal('fish-eye'), top: point, bottom: point,
    widest: z.number().min(0.1).max(0.9), profile: z.enum(['straight', 'rounded']).optional() }),
])).max(128).refine((darts) => new Set(darts.map(({ id }) => id)).size === darts.length);
export type ShirtDart = z.infer<typeof shirtDartsSchema>[number];
export type DartStyle = Extract<ShirtDart, { kind: 'edge' }>['style'];
type Piece = ShirtFixture['pieces'][number];
type Vertex = Piece['contours'][number]['vertices'][number];
type OutlineChange = { vertices: readonly Pick<Vertex, 'pointMm' | 'vertexId'>[] };
export type ProjectedDart = {
  dart: ShirtDart;
  left: readonly ShirtPoint[];
  right: readonly ShirtPoint[];
  guide: readonly ShirtPoint[];
  drills: readonly ShirtPoint[];
  lengthMm: number;
  sewnEdgeMm?: number;
  cut?: OutlineChange;
  cap?: readonly ShirtPoint[];
  cutOutline?: readonly ShirtPoint[];
};

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
export const dartMix = (a: ShirtPoint, b: ShirtPoint, t: number): ShirtPoint =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const vector = (a: ShirtPoint, b: ShirtPoint) => ({ x: b.x - a.x, y: b.y - a.y });
const cross = (a: ShirtPoint, b: ShirtPoint) => a.x * b.y - a.y * b.x;
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
function length(vector: ShirtPoint) { return Math.hypot(vector.x, vector.y); }

export const shirtDartsKey = (workspace: string) => `lekalo:shirt-darts:1:${workspace}`;
export function readShirtDarts(workspace: string): ShirtDart[] {
  try {
    return shirtDartsSchema.parse(JSON.parse(wsLocal.getItem(shirtDartsKey(workspace)) ?? '[]'));
  } catch {
    return [];
  }
}

function edgeVertices(piece: Piece, startId: string, endId: string) {
  const ring = piece.contours[0].vertices;
  const first = ring.findIndex(({ vertexId }) => vertexId === startId);
  const last = ring.findIndex(({ vertexId }) => vertexId === endId);
  if (first < 0 || last < 0 || first === last) throw new Error('The edge of this dart has changed.');
  const count = (last - first + ring.length) % ring.length;
  return Array.from({ length: count + 1 }, (_, index) => ring[(first + index) % ring.length]!);
}

export function dartEdge(piece: Piece, index: number, picked: ShirtPoint, curved = false) {
  const vertices = piece.contours[0].vertices;
  const at = (i: number) => vertices[(i + vertices.length) % vertices.length]!;
  const a = at(index).pointMm;
  const axis = vector(a, at(index + 1).pointMm);
  const size = length(axis);
  if (!size) throw new Error('Choose a straight edge for the dart.');
  const aligned = (first: ShirtPoint, second: ShirtPoint) => {
    if (!curved) return Math.abs(cross(axis, vector(a, first))) / size < 0.1 &&
      Math.abs(cross(axis, vector(a, second))) / size < 0.1;
    const candidate = vector(first, second);
    return dot(axis, candidate) > Math.cos(Math.PI / 5) * size * length(candidate);
  };
  let start = index;
  let end = index + 1;
  while (end - start < vertices.length - 1 && aligned(at(start - 1).pointMm, at(start).pointMm)) start--;
  while (end - start < vertices.length - 1 && aligned(at(end).pointMm, at(end + 1).pointMm)) end++;
  const first = at(start);
  const last = at(end);
  let total = 0;
  let mouthDistance = 0;
  for (let i = start; i < end; i++) {
    const from = at(i).pointMm;
    if (i === index) mouthDistance = total + distance(from, picked);
    total += distance(from, at(i + 1).pointMm);
  }
  return { startId: first.vertexId, endId: last.vertexId, mouth: mouthDistance / total };
}

function distanceToSegment(p: ShirtPoint, a: ShirtPoint, b: ShirtPoint) {
  const d = vector(a, b);
  const scale = dot(d, d);
  const t = scale ? Math.min(1, Math.max(0, dot(vector(a, p), d) / scale)) : 0;
  return distance(p, dartMix(a, b, t));
}

function intersection(a: ShirtPoint, b: ShirtPoint, c: ShirtPoint, d: ShirtPoint) {
  const u = vector(a, b);
  const v = vector(c, d);
  const w = vector(a, c);
  const det = cross(u, v);
  if (Math.abs(det) < 1e-8) return false;
  const t = cross(w, v) / det;
  const s = cross(w, u) / det;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1;
}

function rotate(p: ShirtPoint, center: ShirtPoint, angle: number) {
  const { x, y } = vector(center, p);
  return { x: center.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: center.y + x * Math.sin(angle) + y * Math.cos(angle) };
}

function applyPivot(piece: Piece, dart: Extract<ShirtDart, { kind: 'edge' }>, run: Vertex[],
  mouth: ShirtPoint, tip: ShirtPoint, angle: number): OutlineChange {
  const span = vector(run[0]!.pointMm, run.at(-1)!.pointMm);
  const relative = (p: ShirtPoint) => dot(vector(run[0]!.pointMm, p), span) / dot(span, span);
  const pivoted = new Set(run.filter(({ pointMm }) => relative(pointMm) > dart.mouth + 1e-7).map(({ vertexId }) => vertexId));
  const before = run.findLastIndex(({ pointMm }) => relative(pointMm) < dart.mouth - 1e-7);
  const corner = run.find(({ pointMm }) => Math.abs(relative(pointMm) - dart.mouth) <= 1e-7);
  const leftId = corner?.vertexId ?? `dart:${dart.id}:mouth`;
  const rightId = `dart:${dart.id}:pivot`;
  const vertices = piece.contours[0].vertices.flatMap((vertex) => {
    if (vertex.vertexId === leftId)
      return [vertex, { vertexId: rightId, pointMm: rotate(mouth, tip, angle) }];
    if (!corner && vertex.vertexId === run[before]?.vertexId)
      return [vertex, { vertexId: leftId, pointMm: mouth },
        { vertexId: rightId, pointMm: rotate(mouth, tip, angle) }];
    return [pivoted.has(vertex.vertexId) ? { ...vertex, pointMm: rotate(vertex.pointMm, tip, angle) } : vertex];
  });
  const result = vertices.map(({ pointMm }) => pointMm);
  if (ringSelfIntersects(result)) throw new Error('This width crosses the cut outline. Narrow the dart or lengthen its point.');
  return { vertices };
}

function pointAlongRun(run: readonly Vertex[], mm: number) {
  let remaining = mm;
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!.pointMm, b = run[i]!.pointMm;
    const span = distance(a, b);
    if (remaining <= span && span > 0) return dartMix(a, b, remaining / span);
    remaining -= span;
  }
  return run.at(-1)!.pointMm;
}

export function dartEdgePath(piece: Piece, dart: Pick<Extract<ShirtDart, { kind: 'edge' }>, 'startId' | 'endId'>) {
  return pathOf(edgeVertices(piece, dart.startId, dart.endId).map(({ pointMm }) => pointMm), false);
}

export function authoredDartMouth(piece: Piece, dart: Extract<ShirtDart, { kind: 'edge' }>) {
  const run = edgeVertices(piece, dart.startId, dart.endId);
  const total = run.slice(1).reduce((sum, vertex, i) => sum + distance(run[i]!.pointMm, vertex.pointMm), 0);
  return pointAlongRun(run, dart.mouth * total);
}

function dartSewingFeet(
  sewing: readonly ShirtPoint[], cut: readonly ShirtPoint[], mouth: ShirtPoint, span: ShirtPoint, widthMm: number,
) {
  const sewPath = pathOf(sewing, true);
  if (!sewPath || projectOnRing(mouth, sewPath.pts).d < 0.1) return;
  const station = projectOnRing(mouth, sewPath.pts, sewPath.cum);
  const sewDirection = vector(sewPath.pts[station.edge]!, sewPath.pts[(station.edge + 1) % sewPath.pts.length]!);
  const half = widthMm / 2 * (dot(span, sewDirection) >= 0 ? 1 : -1);
  const a = pointAt(sewPath, station.s - half);
  const b = pointAt(sewPath, station.s + half);
  const axis = vector(a, b);
  if (length(axis) < widthMm * 0.7 || dot(span, axis) < 0.45 * length(span) * length(axis) ||
      !inside(dartMix(station.p, projectOnRing(station.p, cut).p, 0.5), cut))
    throw new Error('Move the dart mouth away from a corner of the sewing line.');
  return { a, b, center: station.p };
}

function dartCutCap(outline: readonly ShirtPoint[], tip: ShirtPoint, a: ShirtPoint, b: ShirtPoint) {
  const cut = pathOf(outline, true);
  if (!cut) return;
  const ray = (foot: ShirtPoint) => {
    const direction = vector(tip, foot);
    let first: { at: ShirtPoint; arc: number; tangent: ShirtPoint; time: number } | undefined;
    for (let i = 0; i < cut.pts.length; i++) {
      const start = cut.pts[i]!;
      const end = cut.pts[(i + 1) % cut.pts.length]!;
      const tangent = vector(start, end);
      const determinant = cross(direction, tangent);
      if (Math.abs(determinant) < 1e-8) continue;
      const offset = vector(tip, start);
      const time = cross(offset, tangent) / determinant;
      const along = cross(offset, direction) / determinant;
      if (time < 1 || time >= (first?.time ?? Infinity) || along < 0 || along > 1) continue;
      first = { at: dartMix(start, end, along), arc: cut.cum[i]! + length(tangent) * along, tangent, time };
    }
    return first;
  };
  const A = ray(a);
  const B = ray(b);
  if (!A || !B) return;
  const unit = (p: ShirtPoint) => ({ x: p.x / length(p), y: p.y / length(p) });
  const legA = unit(vector(tip, a));
  const legB = unit(vector(tip, b));
  const bisector = { x: legA.x + legB.x, y: legA.y + legB.y };
  const projection = dot(A.tangent, legA);
  // Unfold the cut edge about the first leg to locate the fold peak.
  const unfolded = { x: 2 * projection * legA.x - A.tangent.x, y: 2 * projection * legA.y - A.tangent.y };
  const denominator = cross(bisector, unfolded);
  if (Math.abs(denominator) < 1e-8) return;
  const apex = dartMix(tip, { x: tip.x + bisector.x, y: tip.y + bisector.y },
    cross(vector(tip, A.at), unfolded) / denominator);
  if (inside(apex, cut.pts) || distance(apex, A.at) > 2 * distance(A.at, B.at)) return;
  const forward = mod(B.arc - A.arc, cut.total);
  const [start, end] = forward <= cut.total / 2 ? [A, B] : [B, A];
  const replaced = mod(end.arc - start.arc, cut.total);
  const rest = cut.pts.map((at, i) => ({ at, arc: mod(cut.cum[i]! - start.arc, cut.total) }))
    .filter(({ arc }) => arc > replaced + 1e-5 && arc < cut.total - 1e-5)
    .sort((left, right) => left.arc - right.arc)
    .map(({ at }) => at);
  const cap = [start.at, apex, end.at];
  const ring = [...cap, ...rest];
  if (ringSelfIntersects(ring)) return;
  const origin = ring.indexOf(cut.pts[0]!);
  const cutOutline = origin > 0 ? [...ring.slice(origin), ...ring.slice(0, origin)] : ring;
  return { cap, cutOutline };
}

function edgeDart(fixture: ShirtFixture, piece: Piece, dart: Extract<ShirtDart, { kind: 'edge' }>): ProjectedDart {
  const run = edgeVertices(piece, dart.startId, dart.endId);
  const a = run[0]!.pointMm;
  const b = run.at(-1)!.pointMm;
  const widthMm = dart.fixedMouth ? distance(a, b) : dart.widthMm;
  if (widthMm < 2) throw new Error('Leave at least 2 mm at the dart opening.');
  const span = vector(a, b);
  const total = run.slice(1).reduce((sum, vertex, i) => sum + distance(run[i]!.pointMm, vertex.pointMm), 0);
  const half = widthMm / (2 * total);
  if (!dart.fixedMouth && (dart.mouth - half < 0.001 || dart.mouth + half > 0.999))
    throw new Error('The mouth is too close to a corner for this width.');
  if (dart.style === 'keep-edge' && run.some(({ pointMm }) => Math.abs(cross(span, vector(a, pointMm))) / total > 0.15))
    throw new Error('Choose a straight part of the cut edge for this dart.');
  const tip = fromPieceFraction(piece, dart.tip);
  const mouth = dart.fixedMouth ? dartMix(a, b, 0.5) : pointAlongRun(run, dart.mouth * total);
  const physicalCut = shirtGeneratedCut(fixture, piece.pieceId) ??
    shirtConstructionFeatures(fixture, piece.pieceId)?.seamAllowance?.cut ??
    piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const sewing = shirtStitchingContour(fixture, piece.pieceId);
  const sewFeet = !dart.fixedMouth && dart.style === 'take-in' && sewing && dartSewingFeet(sewing, physicalCut, mouth, span, widthMm);
  const lengthMm = distance(tip, sewFeet ? sewFeet.center : mouth);
  if (lengthMm < 10 || widthMm >= lengthMm * 1.9)
    throw new Error('Put the point farther inside the piece or reduce the width.');
  const turn = Math.sign(cross(span, vector(mouth, tip))) * 2 * Math.asin(widthMm / (2 * lengthMm));
  const keep = !dart.fixedMouth && dart.style === 'keep-edge';
  const footA = dart.fixedMouth ? a : sewFeet ? sewFeet.a : keep ? mouth : pointAlongRun(run, dart.mouth * total - widthMm / 2);
  const footB = dart.fixedMouth ? b : sewFeet ? sewFeet.b : keep ? rotate(mouth, tip, turn) : pointAlongRun(run, dart.mouth * total + widthMm / 2);
  const fold = shirtConstructionFeatures(fixture, piece.pieceId)?.fold;
  if (dart.blend && fold && [footA, footB].some((foot) => distanceToSegment(foot, fold.a, fold.b) < 0.1))
    throw new Error('Move the dart opening off the cut-on-fold edge before blending.');
  if (fixture.authoredDarts?.some(({ dart: other }) =>
    other.id !== dart.id && other.pieceId === dart.pieceId && other.kind === 'edge' &&
    (other.blend || dart.blend) && (keep || other.style === 'keep-edge')))
    throw new Error('This piece has multiple darts with Keep edge. Use Take in darts here or turn off blending.');
  const drill = dartMix(tip, dartMix(footA, footB, 0.5), 3 / lengthMm);
  const cut = keep ? applyPivot(piece, dart, run, mouth, tip, turn) : undefined;
  const openOutline = cut?.vertices.map(({ pointMm }) => pointMm) ?? physicalCut;
  const blended = dart.blend && blendDartCut(openOutline, tip, [footA, footB], dart.foldToward ?? 'start');
  if (dart.blend && !blended)
    throw new Error('Dart blending needs room on each side of the opening. Move it away from a corner or reduce its width.');
  const cuttingEdge = blended || (sewFeet && dartCutCap(physicalCut, tip, footA, footB));
  return { dart: dart.fixedMouth ? { ...dart, widthMm } : dart, left: [footA, tip], right: [footB, tip], guide: [tip], drills: [drill], lengthMm,
    sewnEdgeMm: dart.fixedMouth ? undefined : keep ? total : total - widthMm,
    ...(cuttingEdge || undefined),
    cut };
}

function fishDart(piece: Piece, dart: Extract<ShirtDart, { kind: 'fish-eye' }>): ProjectedDart {
  const top = fromPieceFraction(piece, dart.top);
  const bottom = fromPieceFraction(piece, dart.bottom);
  const direction = vector(top, bottom);
  const lengthMm = length(direction);
  if (lengthMm < 20) throw new Error('The points of a fish-eye dart must be at least 20 mm apart.');
  const waist = dartMix(top, bottom, dart.widest);
  const normal = { x: direction.y / lengthMm, y: -direction.x / lengthMm };
  const makeLeg = (sign: number) => {
    const stations = Array.from({ length: 25 }, (_, i) => i / 24);
    stations.push(dart.widest);
    return [...new Set(stations)].sort((a, b) => a - b).map((t) => {
      const center = dartMix(top, bottom, t);
      const ratio = t < dart.widest ? t / dart.widest : (1 - t) / (1 - dart.widest);
      const profile = dart.profile === 'straight' ? ratio : Math.sin(ratio * Math.PI / 2);
      const offset = profile * dart.widthMm / 2 * sign;
      return { x: center.x + offset * normal.x, y: center.y + offset * normal.y };
    });
  };
  return { dart, left: makeLeg(-1), right: makeLeg(1), guide: [top, waist, bottom],
    drills: [top, waist, bottom], lengthMm };
}

export function dartPaths(dart: ProjectedDart) {
  return dart.dart.kind === 'edge'
    ? [dart.left[0]!, dart.guide[0]!, dart.right[0]!]
    : [...dart.left, ...dart.right.slice(1, -1).reverse()];
}

export function projectDart(fixture: ShirtFixture, dart: ShirtDart): ProjectedDart {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === dart.pieceId);
  if (!piece) throw new Error('This dart has no pattern piece.');
  const projected = dart.kind === 'edge' ? edgeDart(fixture, piece, dart) : fishDart(piece, dart);
  const outer = projected.cut?.vertices ?? piece.contours[0].vertices;
  const ring = projected.cutOutline ?? outer.map(({ pointMm }) => pointMm);
  const tablePiece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === dart.pieceId);
  const holes = tablePiece?.contours.filter(({ role }) => role === 'hole').map(({ vertices }) =>
    vertices.map(({ pointMm }) => pointMm)) ?? [];
  if (dart.kind === 'edge' && dart.blend && holes.some((hole) => !ringStrictlyInside(hole, ring)))
    throw new Error('Dart blending crosses a cut-out. Move the dart away from it.');
  const paths = [projected.left, projected.right];
  const points = paths.flatMap((path) => path.flatMap((point, index) => {
    if (dart.kind === 'edge' && index === 0) return [];
    if (!index) return [point];
    const previous = path[index - 1]!;
    return [dartMix(previous, point, 0.25), dartMix(previous, point, 0.5), dartMix(previous, point, 0.75), point];
  }));
  const edges = (points: readonly ShirtPoint[]) => points.map((a, i) => [a, points[(i + 1) % points.length]!] as const);
  const cutEdges = edges(ring);
  const holeEdges = holes.flatMap(edges);
  if (points.some((p) => !inside(p, ring) || holes.some((hole) => inside(p, hole))))
    throw new Error('Keep the dart and its point on the fabric.');
  if (dart.kind === 'fish-eye' && points.some((p) =>
    [...cutEdges, ...holeEdges].some(([a, b]) => distanceToSegment(p, a, b) < 9.99)))
    throw new Error('Keep a fish-eye dart at least 10 mm from the cut edges.');
  const runs = paths.flatMap((path) => path.slice(1).map((b, i) => [path[i]!, b] as const));
  if (runs.some(([a, b]) => holeEdges.some(([c, d]) => intersection(a, b, c, d))))
    throw new Error('The dart crosses a cut-out.');
  for (const other of fixture.authoredDarts ?? []) {
    if (other.dart.pieceId !== dart.pieceId || other.dart.id === dart.id) continue;
    const boundaries = [other.left, other.right].flatMap((path) => path.slice(1).map((b, i) => [path[i]!, b] as const));
    if (runs.some(([a, b]) => boundaries.some(([c, d]) => {
      const sharedPivot = dart.kind === 'edge' && dart.fixedMouth &&
        other.dart.kind === 'edge' && other.dart.fixedMouth && distance(b, d) < 1e-6;
      if (!sharedPivot) return intersection(a, b, c, d);
      const left = vector(b, a), right = vector(d, c);
      return Math.abs(cross(left, right)) < 1e-6 && dot(left, right) > 0;
    })))
      throw new Error('Move the dart clear of the existing dart.');
  }
  if (dart.kind === 'edge') {
    const edge = edgeVertices(piece, dart.startId, dart.endId);
    const total = distance(edge[0]!.pointMm, edge.at(-1)!.pointMm);
    const center = edge[0]!.normalizedArc + dart.mouth * total / piece.total;
    const half = dart.widthMm / (2 * piece.total);
    const sides = fixture.seams.flatMap((seam) => [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])]);
    if (projected.cut && sides.some(({ pieceId, range }) => pieceId === piece.pieceId && [-1, 0, 1].some((shift) =>
      center - half < range[1] + shift - 1e-8 && center + half > range[0] + shift + 1e-8)))
      throw new Error('Remove the seam across this opening before adding a dart.');
    if (projected.cut && (fixture.authoredAllowances?.has(piece.pieceId) || fixture.authoredFinishes?.has(piece.pieceId)))
      throw new Error('Remove the authored allowance or finish before pivoting this edge.');
  }
  return projected;
}

function replaceContour(fixture: ShirtFixture, projected: ProjectedDart): ShirtFixture {
  const { cut, dart } = projected;
  if (!cut) return fixture;
  const original = fixture.pieces.find(({ pieceId }) => pieceId === dart.pieceId)!;
  let total = 0;
  const arc = cut.vertices.map(({ pointMm }, i) => {
    const from = total;
    total += distance(pointMm, cut.vertices[(i + 1) % cut.vertices.length]!.pointMm);
    return from;
  });
  const vertices = cut.vertices.map((vertex, ordinal) => ({ ...vertex, ordinal, normalizedArc: arc[ordinal]! / total }));
  const contour = { ...original.contours[0], vertices, total };
  const xs = vertices.map(({ pointMm }) => pointMm.x);
  const ys = vertices.map(({ pointMm }) => pointMm.y);
  const replacement = { ...original, total, contours: [contour, ...original.contours.slice(1)],
    cameraMm: { ...original.cameraMm, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) } };
  const pieces = fixture.pieces.map((piece) => piece.pieceId === dart.pieceId ? replacement : piece);
  const replaceSide = (side: ShirtSide): ShirtSide => {
    if (side.pieceId !== dart.pieceId || side.contourId !== contour.contourId) return side;
    const first = vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds[0]);
    const last = vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds.at(-1));
    const end = last < first || (side.range[1] === 1 && last === 0) ? last + vertices.length : last;
    const path = Array.from({ length: end - first + 1 }, (_, i) => vertices[(i + first) % vertices.length]!);
    const range = seamWalkRange(vertices, first, end - first, side.trim);
    return { ...side, range, lengthMm: (range[1] - range[0]) * total,
      vertexIds: path.map(({ vertexId }) => vertexId), samples: trimSeamSamples(path.map(({ pointMm }) => pointMm), side.trim) };
  };
  return {
    ...fixture, pieces, projection: { ...fixture.projection, pieces },
    tableProjection: { ...fixture.tableProjection, pieces: fixture.tableProjection.pieces.map((piece) =>
      piece.pieceId === dart.pieceId ? { ...piece, contours: [contour, ...piece.contours.slice(1)] } : piece) },
    seams: fixture.seams.map((seam) => ({ ...seam, sideA: replaceSide(seam.sideA), sideB: replaceSide(seam.sideB),
      sideATail: seam.sideATail?.map(replaceSide), sideBTail: seam.sideBTail?.map(replaceSide) })),
  };
}

export function applyShirtDarts(fixture: ShirtFixture, darts: readonly ShirtDart[], strict = false): ShirtFixture {
  if (!darts.length) return fixture;
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const authoredDartCuts = new Map(fixture.authoredDartCuts);
  let current = { ...fixture, pieceFeatures, authoredDartCuts };
  const rejected: { id: string; reason: string }[] = [];
  for (const dart of darts) {
    try {
      const projected = projectDart(current, dart);
      if (projected.cutOutline) authoredDartCuts.set(dart.pieceId, projected.cutOutline);
      current = { ...replaceContour(current, projected), pieceFeatures, authoredDartCuts,
        authoredDarts: [...(current.authoredDarts ?? []), projected] };
      const piece = current.pieces.find(({ pieceId }) => pieceId === dart.pieceId)!;
      const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
      const features = pieceFeatures.get(key);
      if (!features) continue;
      const author = { origin: 'operator' as const, ranges: [], confidence: 1 };
      pieceFeatures.set(key, {
        ...features,
        internal: [...features.internal, { ...author, kind: 'internal', pts: dartPaths(projected),
          closed: dart.kind === 'fish-eye', label: dart.kind === 'edge' ? 'draft-cad:dart' : 'draft-cad:fish-eye' }],
        drills: [...features.drills, ...projected.drills.map((at) => ({ ...author, kind: 'drill' as const,
          at, form: 'circle' as const, sizeMm: 1.5 }))],
      });
    } catch (reason) {
      if (strict) throw reason;
      rejected.push({ id: dart.id, reason: reason instanceof Error ? reason.message : String(reason) });
    }
  }
  return { ...current, rejectedDarts: rejected.length ? rejected : undefined };
}
