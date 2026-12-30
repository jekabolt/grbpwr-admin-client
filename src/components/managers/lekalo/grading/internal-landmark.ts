import { dist, pathOf } from 'lib/grade-map/geom';
import { uniqueStation } from './guide-station';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { assertInternalGeometry } from '../internal-drawing';
import {
  internalReference,
  patternBindingReference,
  patternMarkControls,
  toPieceFraction,
  type PatternMark,
} from '../pattern-marks';
import {
  pointLineBindingSchema,
  referenceKey,
  resolvePointLineBinding,
} from '../point-line-binding';
import { internalRoute, type InternalRuler } from './internal-ruler';
import { stackPoint, type GradeFrame } from './stack';

// Keep the identity of the source through a reordered DXF and a rotated Stack.
export function landmarkLines(fixture: ShirtFixture, lines: InternalRuler[]) {
  return lines.flatMap((line) => {
    const ref = line.feature && internalReference(fixture, line.feature);
    return ref && !line.path.closed ? [{ line, ref, key: referenceKey(ref) }] : [];
  });
}

export function landmarkReview(
  fixture: ShirtFixture,
  pieceId: string,
  lines: ReturnType<typeof landmarkLines>,
  frame: GradeFrame,
  id: string,
  proposed?: string,
) {
  const marks = fixture.authoredPatternMarks?.filter((m) => m.id === id);
  const mark = marks?.[0];
  const link = mark?.pointBindings?.[0];
  if (
    !mark ||
    marks?.length !== 1 ||
    mark.pieceId !== pieceId ||
    mark.mode !== 'drill' ||
    mark.placementKind !== 'landmark' ||
    mark.points.length !== 1 ||
    mark.pointBindings?.length !== 1 ||
    !link ||
    link.level ||
    link.index !== 0 ||
    link.station.unit !== 'mm'
  )
    throw Error('Select a point measured along an internal line.');
  const current = patternMarkControls(fixture, mark).results[0]?.geometry;
  const original = referenceKey(link.reference);
  if (!current || lines.filter((l) => l.key === original).length !== 1)
    throw Error('The original line is missing or ambiguous.');
  const key = proposed ?? original;
  const matches = lines.filter((l) => l.key === key);
  const choice = matches[0];
  const source = choice && patternBindingReference(fixture, pieceId, choice.ref);
  const path = source && pathOf(source.points, false);
  if (!choice || matches.length !== 1 || !path) throw Error('Choose a single open line.');
  const { line, ref } = choice;
  let binding = link;
  if (key !== original) {
    const { s, d } = uniqueStation(path, current.target);
    const origin = link.fromEnd ? current.source.at(-1)! : current.source[0];
    const fromEnd = dist(origin, path.pts.at(-1)!) < dist(origin, path.pts[0]);
    const candidate = {
      ...link,
      reference: ref,
      fromEnd: fromEnd || undefined,
      station: { unit: 'mm' as const, value: fromEnd ? path.total - s : s },
      offsetMm: d,
    };
    const positive = resolvePointLineBinding(source, candidate);
    if (!positive || dist(positive.target, current.target) > 1e-6) candidate.offsetMm = -d;
    const parsed = pointLineBindingSchema.safeParse(candidate);
    if (!parsed.success) throw Error('Choose a closer line.');
    binding = parsed.data;
  }
  const next = { ...mark, pointBindings: [binding] };
  const geometry = patternMarkControls(fixture, next).results[0]?.geometry;
  if (!geometry || dist(geometry.target, current.target) > 1e-6)
    throw Error('This line would move the point. Choose another line.');
  assertInternalGeometry(fixture, next, [geometry.target]);
  const start = binding.fromEnd ? geometry.source.at(-1)! : geometry.source[0];
  const side = dist(start, line.path.pts[0]) < 1e-6 ? 'before' : 'after';
  const route = internalRoute(line, side);
  if (
    route.length !== path.pts.length ||
    route.some((p, i) => dist(p, path.pts[binding.fromEnd ? route.length - 1 - i : i]) > 1e-6)
  )
    throw Error('The line changed. Select the point again.');
  const at = stackPoint(frame, geometry.target),
    base = stackPoint(frame, geometry.base);
  const measured = pathOf(route, false)!;
  const offset =
    Math.abs(at.x - base.x) > Math.abs(at.y - base.y)
      ? at.x < base.x
        ? 'left'
        : 'right'
      : at.y < base.y
        ? 'below'
        : 'above';
  return {
    key,
    original,
    line,
    route,
    segment: [
      ...measured.pts.filter((_, i) => measured.cum[i] < binding.station.value - 1e-8),
      geometry.base,
    ],
    geometry,
    distance: binding.station.value,
    origin: line.sides[side === 'before' ? 0 : 1].toLowerCase(),
    offset,
    offsetMm: Math.abs(binding.offsetMm),
    update: key !== original ? next : undefined,
  };
}

// The display orders a line by its position on screen. Resolve that direction
// against the actual source before storing a distance, including after Stack.
export function internalLandmark(
  fixture: ShirtFixture,
  pieceId: string,
  ruler: InternalRuler,
  route: readonly ShirtPoint[],
  distance: number,
  at: ShirtPoint,
): Omit<PatternMark, 'id'> {
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
  const reference = ruler.feature && internalReference(fixture, ruler.feature);
  const source = reference && patternBindingReference(fixture, pieceId, reference);
  const path = source && pathOf(source.points, false);
  if (!piece || !reference || !path || ruler.path.closed)
    throw Error('Choose a line with a unique start and end.');
  const same = (reverse: boolean) =>
    path.pts.length === route.length &&
    path.pts.every((p, i) => dist(p, route[reverse ? route.length - 1 - i : i]!) < 1e-6);
  const fromEnd = same(true);
  if (fromEnd === same(false)) throw Error('Select the original line again.');
  const binding = pointLineBindingSchema.safeParse({
    index: 0,
    reference,
    station: { unit: 'mm', value: distance },
    fromEnd: fromEnd || undefined,
    offsetMm: 0,
  });
  if (!binding.success) throw Error('Check the distance on this line.');
  const geometry = resolvePointLineBinding(source, binding.data);
  if (!geometry || dist(geometry.target, at) > 1e-5) throw Error('Check the start of this line.');
  for (const mark of fixture.authoredPatternMarks ?? []) {
    if (mark.pieceId !== pieceId || mark.placementKind !== 'landmark') continue;
    if (!mark.pointBindings?.length) continue;
    const current = patternMarkControls(fixture, mark).results[0]?.geometry;
    if (current && dist(current.target, at) < 0.001) throw Error('Point already linked here.');
  }
  const mark: PatternMark = {
    id: '',
    mode: 'drill',
    placementKind: 'landmark',
    pieceId,
    points: [toPieceFraction(piece, at)],
    pointBindings: [binding.data],
  };
  assertInternalGeometry(fixture, mark, [at]);
  return mark;
}
