import { splitDraftCutPathV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-cut-geometry-executor-v1';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { dist, mod, signedArea } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { assertPatternOutline } from './workspace-pieces';

type Piece = ShirtFixture['pieces'][number];
type Vertex = Pick<Piece['contours'][number]['vertices'][number], 'pointMm' | 'vertexId'>;
export type Opening = readonly [Vertex, Vertex];
export type DartRotationTarget = ShirtPoint | { opening: readonly [ShirtPoint, ShirtPoint] };
export type DartRotationSettings = { fraction: number; fixed: 'before' | 'after'; lengthMm?: number };
const tolerance = 0.1;
const epsilon = 1e-6;

function interpolate(a: ShirtPoint, b: ShirtPoint, t: number) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function turn(center: ShirtPoint, from: ShirtPoint, to: ShirtPoint) {
  const a = { x: from.x - center.x, y: from.y - center.y };
  const b = { x: to.x - center.x, y: to.y - center.y };
  return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
}

export function equalDartTip(a: ShirtPoint, b: ShirtPoint, tip: ShirtPoint) {
  const centre = interpolate(a, b, 0.5);
  const x = b.x - a.x, y = b.y - a.y;
  const along = ((tip.x - centre.x) * x + (tip.y - centre.y) * y) / (x * x + y * y);
  return { x: tip.x - along * x, y: tip.y - along * y };
}

export function intersectDartAxes(
  source: readonly [ShirtPoint, ShirtPoint], sourceTip: ShirtPoint,
  target: readonly [ShirtPoint, ShirtPoint], targetTip: ShirtPoint,
): ShirtPoint {
  const a = interpolate(...source, 0.5);
  const b = interpolate(...target, 0.5);
  const dx = sourceTip.x - a.x, dy = sourceTip.y - a.y;
  const ex = targetTip.x - b.x, ey = targetTip.y - b.y;
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < epsilon) throw new Error('Choose a dart whose centreline crosses the original centreline.');
  const t = ((b.x - a.x) * ey - (b.y - a.y) * ex) / det;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function rotateDartGeometry(
  piece: Piece, feet: readonly [ShirtPoint, ShirtPoint], pivot: ShirtPoint,
  target: DartRotationTarget, settings: DartRotationSettings, dartId: string,
) {
  const { fraction, fixed, lengthMm } = settings;
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1)
    throw new Error('Enter a transfer amount greater than 0% and up to 100%.');
  const vertices = piece.contours[0].vertices;
  const outline = vertices.map(({ pointMm }) => pointMm);
  if (!inside(pivot, outline)) throw new Error('The pivot is outside the piece. Choose a different destination.');
  const arc = [0];
  for (const [index, point] of outline.entries())
    arc.push(arc[index]! + dist(point, outline[(index + 1) % outline.length]!));
  const perimeter = arc.at(-1)!;
  const projectStation = (point: ShirtPoint) => {
    const { seg, t, d } = closestOnPolyline(point, outline, true);
    if (d > tolerance) throw new Error('Choose an opening on this pattern outline.');
    return arc[seg]! + (arc[seg + 1]! - arc[seg]!) * t;
  };
  if (Math.abs(dist(feet[0], pivot) - dist(feet[1], pivot)) > tolerance)
    throw new Error('Rotate dart needs equal legs. Centre the dart point before transferring its intake.');
  const start = projectStation(feet[0]);
  const distanceFromStart = (station: number) => mod(station - start, perimeter);
  const sourceEnd = distanceFromStart(projectStation(feet[1]));
  const [targetA, targetB] = 'opening' in target ? target.opening : [target, target];
  const targetStart = distanceFromStart(projectStation(targetA));
  const targetEnd = distanceFromStart(projectStation(targetB));
  if (targetStart < sourceEnd + tolerance || targetEnd < targetStart - epsilon || targetEnd > perimeter - tolerance)
    throw new Error('Choose a destination clear of the original dart opening.');
  if ('opening' in target && Math.abs(dist(pivot, targetA) - dist(pivot, targetB)) > tolerance)
    throw new Error('Choose a destination dart with equal legs at this pivot.');
  const sourceJoin = splitDraftCutPathV1(outline, [feet[1], pivot, targetA]);
  const targetJoin = splitDraftCutPathV1(outline, [feet[0], pivot, targetB]);
  if (!sourceJoin.ok || !targetJoin.ok)
    throw new Error('The transfer crosses the pattern edge. Choose a destination visible from the pivot.');
  const intake = turn(pivot, feet[1], feet[0]);
  if (Math.abs(intake) < 0.005) throw new Error('There is too little dart intake to transfer.');
  const angle = intake * fraction * (fixed === 'before' ? 1 : -1);
  const c = Math.cos(angle), s = Math.sin(angle);
  const swing = ({ x, y }: ShirtPoint): ShirtPoint => ({
    x: pivot.x + (x - pivot.x) * c - (y - pivot.y) * s,
    y: pivot.y + (x - pivot.x) * s + (y - pivot.y) * c,
  });
  const stationary = fixed === 'before' ? (p: ShirtPoint) => p : swing;
  const moving = fixed === 'before' ? swing : (p: ShirtPoint) => p;
  const stations = vertices.map((vertex, i) => ({ vertex, s: distanceFromStart(arc[i]!) }))
    .map((entry) => entry.s > perimeter - epsilon ? { ...entry, s: 0 } : entry)
    .sort((a, b) => a.s - b.s);
  const findAt = (at: ShirtPoint) => stations.find(({ vertex }) => dist(vertex.pointMm, at) < epsilon)?.vertex.vertexId;
  const startFoot: Vertex = { vertexId: findAt(feet[0]) ?? `rotate:${dartId}:source-a`, pointMm: stationary(feet[0]) };
  const nextFoot: Vertex = { vertexId: findAt(feet[1]) ?? `rotate:${dartId}:source-b`, pointMm: moving(feet[1]) };
  const newA: Vertex = { vertexId: findAt(targetA) ?? `rotate:${dartId}:target-a`, pointMm: moving(targetA) };
  const newB: Vertex = { vertexId: targetEnd > targetStart + epsilon && findAt(targetB) || `rotate:${dartId}:target-b`, pointMm: stationary(targetB) };
  function pathBetween(min: number, max: number, map: (point: ShirtPoint) => ShirtPoint) {
    return stations.filter(({ s }) => s > min + epsilon && s < max - epsilon)
      .map(({ vertex }) => ({ ...vertex, pointMm: map(vertex.pointMm) }));
  }
  const remaining = fraction < 1;
  const result = [startFoot, ...(remaining ? [nextFoot] : []),
    ...pathBetween(sourceEnd, targetStart, moving), newA, newB, ...pathBetween(targetEnd, perimeter, stationary)];
  const originalStart = result.findIndex(({ vertexId }) => vertexId === vertices[0]!.vertexId);
  if (originalStart > 0) result.push(...result.splice(0, originalStart));
  const points = result.map(({ pointMm }) => pointMm);
  assertPatternOutline(points, points);
  if (Math.sign(signedArea(points)) !== Math.sign(signedArea(outline)))
    throw new Error('This rotation would reverse the pattern outline.');
  const opening: Opening = [newA, newB];
  const retained: Opening | undefined = remaining ? [startFoot, nextFoot] : undefined;
  if (dist(newA.pointMm, newB.pointMm) < 2 || retained && dist(startFoot.pointMm, nextFoot.pointMm) < 2)
    throw new Error('Leave at least 2 mm at every dart opening.');
  const bisector = interpolate(newA.pointMm, newB.pointMm, 0.5);
  const naturalLength = dist(bisector, pivot);
  const length = lengthMm ?? naturalLength;
  if (!Number.isFinite(length) || length < 10 || length > naturalLength + tolerance)
    throw new Error(`Enter a dart length from 10 to ${Number(naturalLength.toFixed(2))} mm.`);
  const tip = interpolate(bisector, pivot, length / naturalLength);
  const moveStart = fixed === 'before' ? sourceEnd : targetEnd;
  const moveEnd = fixed === 'before' ? targetStart : perimeter;
  const rim = [fixed === 'before' ? feet[1] : targetB,
    ...pathBetween(moveStart, moveEnd, (p) => p).map(({ pointMm }) => pointMm),
    fixed === 'before' ? targetA : feet[0], pivot];
  const moves = (point: ShirtPoint) => inside(point, rim) || closestOnPolyline(point, rim, true).d < epsilon;
  const intakeRings = [[feet[0], ...pathBetween(0, sourceEnd, (p) => p).map(({ pointMm }) => pointMm), feet[1], pivot]];
  if (targetEnd - targetStart > epsilon)
    intakeRings.push([targetA, ...pathBetween(targetStart, targetEnd, (p) => p).map(({ pointMm }) => pointMm), targetB, pivot]);
  return { vertices: result, outline: points, intake, angle, pivot, tip, opening, retained, naturalLength, movingPanel: rim,
    inIntake: (point: ShirtPoint) => intakeRings.some((ring) => inside(point, ring) || closestOnPolyline(point, ring, true).d < epsilon),
    sector: (point: ShirtPoint) => moves(point) ? 'moving' : 'fixed',
    map: (point: ShirtPoint) => moves(point) ? swing(point) : point,
    mapWithAnchor: (point: ShirtPoint, anchor: ShirtPoint) => moves(anchor) ? swing(point) : point };
}
