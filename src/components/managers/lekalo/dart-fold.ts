import { ringSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { dist, lerp, mod, pathOf, pointAt, signedArea, type Path } from 'lib/grade-map/geom';
import type { ShirtPoint } from './fixture';

type Point = ShirtPoint;
type Mouth = { at: Point; arc: number };
type DartLegs = readonly [Point, Point];
type DartMouth = { tip: Point; feet: DartLegs };
export type DartFoldDirection = 'start' | 'end';

const delta = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y });
const norm = ({ x, y }: Point) => Math.hypot(x, y);
const offset = (a: Point, v: Point, d: number) => ({ x: a.x + v.x * d, y: a.y + v.y * d });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const unit = (v: Point) => offset({ x: 0, y: 0 }, v, 1 / norm(v));
const polar = (theta: number) => ({ x: Math.cos(theta), y: Math.sin(theta) });
const angle = ({ x, y }: Point) => Math.atan2(y, x);
const wrap = (theta: number) => Math.atan2(Math.sin(theta), Math.cos(theta));
const perpendicular = ({ x, y }: Point) => ({ x: -y, y: x });

function cutRay(path: Path, tip: Point, foot: Point, exteriorTolerance = 0): Mouth | undefined {
  const ray = delta(tip, foot);
  const minimumDepth = 1 - exteriorTolerance / norm(ray) - 0.00001;
  let first = Infinity;
  let hit: Mouth | undefined;
  path.pts.forEach((start, index) => {
    const edge = delta(start, path.pts[(index + 1) % path.pts.length]!);
    const denominator = cross(ray, edge);
    if (Math.abs(denominator) < 1e-8) return;
    const origin = delta(tip, start);
    const depth = cross(origin, edge) / denominator;
    const along = cross(origin, ray) / denominator;
    if (depth < minimumDepth || depth >= first || along < -1e-8 || along > 1 + 1e-8) return;
    first = depth;
    hit = { at: offset(tip, ray, depth), arc: mod(path.cum[index]! + along * norm(edge), path.total) };
  });
  return hit;
}

function rimAtMouth(points: readonly Point[], tip: Point, [a, b]: DartLegs, exteriorTolerance = 0) {
  const rim = pathOf(points, true);
  if (!rim) return;
  const A = cutRay(rim, tip, a, exteriorTolerance);
  const B = cutRay(rim, tip, b, exteriorTolerance);
  if (!A || !B || dist(A.at, B.at) < 0.1) return;
  const forward = mod(B.arc - A.arc, rim.total);
  const [start, end] = forward <= rim.total / 2 ? [A, B] : [B, A];
  const opening = mod(end.arc - start.arc, rim.total);
  if (opening > Math.max(10, dist(A.at, B.at) * 3)) return;
  return { rim, A, B, start, end };
}

function arcInterior(path: Path, start: number, mm: number, stations: readonly Mouth[] = []) {
  const vertices = path.pts.map((at, index) => ({ at, arc: path.cum[index]! }));
  return [...vertices, ...stations].map(({ at, arc }) => ({ at, after: mod(arc - start, path.total) }))
    .filter(({ after }) => after > 1e-6 && after < mm - 1e-6)
    .sort((a, b) => a.after - b.after)
    .filter(({ after }, index, sorted) => index === 0 || after - sorted[index - 1]!.after > 1e-6)
    .map(({ at }) => at);
}

function foldFrame(tip: Point, [a, b]: DartLegs, toward: DartFoldDirection) {
  const A = angle(delta(tip, a));
  const opening = wrap(angle(delta(tip, b)) - A);
  const half = Math.abs(opening) / 2;
  if (half < 1e-4 || half > Math.PI / 3) return;
  const mean = A + opening / 2;
  const shift = (toward === 'start' ? -1 : 1) * opening / 2;
  const radiusA = dist(tip, a);
  const radiusB = dist(tip, b);
  const radius = toward === 'start' ? radiusA : radiusB;
  const stretch = Math.PI / (Math.PI - half);
  const fold = (point: Point) => {
    const ray = delta(tip, point);
    const r = norm(ray);
    if (r < 1e-8) return tip;
    const t = wrap(angle(ray) - mean);
    const outside = Math.max(0, Math.abs(t) - half);
    const theta = mean + Math.sign(t) * outside * stretch + shift;
    const proximity = Math.max(0, 1 - outside / Math.max(half * 3, 0.12));
    const alongOpening = Math.max(0, Math.min(1, 0.5 + t / opening));
    const legRadius = radiusA + (radiusB - radiusA) * alongOpening;
    const tipWeight = Math.min(1, r / (0.5 * Math.min(radiusA, radiusB)));
    const weight = proximity * proximity * (3 - 2 * proximity) * tipWeight;
    return offset(tip, polar(theta), Math.max(0, r + (radius - legRadius) * weight));
  };
  return { fold, stretch, radius };
}

export function foldDartOutline(
  points: readonly Point[],
  tip: Point,
  feet: DartLegs,
  toward: DartFoldDirection,
  options?: { pendingMouths: readonly DartMouth[]; onFoldedRim: boolean },
) {
  const tolerance = options?.onFoldedRim ? 0.25 : 0;
  const rim = rimAtMouth(points, tip, feet, tolerance);
  if (!rim) return;
  const frame = foldFrame(tip, [rim.A.at, rim.B.at], toward);
  if (!frame) return;
  const { fold } = frame;
  const mm = mod(rim.start.arc - rim.end.arc, rim.rim.total);
  const stations = options?.pendingMouths.flatMap(({ tip, feet }) =>
    feet.flatMap((foot) => cutRay(rim.rim, tip, foot, tolerance) ?? []));
  const fabric = [rim.end.at, ...arcInterior(rim.rim, rim.end.arc, mm, stations), rim.start.at];
  const outline = fabric.slice(0, -1).flatMap((point, index) => {
    const next = fabric[index + 1]!;
    const steps = Math.max(1, Math.ceil(dist(point, next) / 4));
    return Array.from({ length: steps }, (_, step) => fold(lerp(point, next, step / steps)));
  });
  const ring = outline.filter((point, i) => dist(point, outline[(i + 1) % outline.length]!) > 0.005);
  if (ring.length < 3 || ringSelfIntersects(ring)) return;
  return { outline: ring, fold };
}

function smoothSpan(a: Point, directionA: Point, b: Point, directionB: Point) {
  const reach = dist(a, b) / 3;
  const c = offset(a, directionA, reach);
  const d = offset(b, directionB, -reach);
  return Array.from({ length: 13 }, (_, step) => {
    const t = step / 12;
    return lerp(lerp(lerp(a, c, t), lerp(c, d, t), t), lerp(lerp(c, d, t), lerp(d, b, t), t), t);
  });
}

function rimSupport(rim: Path, arc: number, travel: -1 | 1, maximum: number) {
  let distance = maximum;
  for (const [index, corner] of rim.pts.entries()) {
    const reach = mod((rim.cum[index]! - arc) * travel, rim.total);
    if (reach <= 1e-6 || reach >= distance) continue;
    const incoming = unit(delta(rim.pts[(index + rim.pts.length - 1) % rim.pts.length]!, corner));
    const outgoing = unit(delta(corner, rim.pts[(index + 1) % rim.pts.length]!));
    if (dot(incoming, outgoing) < Math.cos(Math.PI / 4)) distance = reach;
  }
  const station = arc + distance * travel;
  const at = pointAt(rim, station);
  const tangent = unit(delta(pointAt(rim, station - (travel === -1 ? 0 : 0.02)),
    pointAt(rim, station + (travel === -1 ? 0.02 : 0))));
  return { at, tangent, station, distance };
}

/** True the open cutting edge using a shared tangent for both legs in the folded frame. */
export function blendDartCut(points: readonly Point[], tip: Point, feet: DartLegs, toward: DartFoldDirection) {
  const mouth = rimAtMouth(points, tip, feet);
  if (!mouth) return;
  const { rim, A, B, start, end } = mouth;
  const frame = foldFrame(tip, [A.at, B.at], toward);
  if (!frame) return;
  const rest = mod(start.arc - end.arc, rim.total);
  const reach = Math.min(20, dist(start.at, end.at) * 0.65, rest / 4);
  const before = rimSupport(rim, start.arc, -1, reach);
  const after = rimSupport(rim, end.arc, 1, reach);
  if (Math.min(before.distance, after.distance) < 0.5) return;
  const axes = (point: Point) => {
    const ray = delta(tip, point);
    const radial = unit(ray);
    return { radial, lateral: perpendicular(radial), scale: frame.stretch * frame.radius / norm(ray) };
  };
  const oldStart = unit(delta(pointAt(rim, start.arc - 0.02), start.at));
  const oldEnd = unit(delta(end.at, pointAt(rim, end.arc + 0.02)));
  const foldedTangent = (at: Point, tangent: Point) => {
    const { radial, lateral, scale } = axes(at);
    return unit({ x: dot(radial, tangent), y: dot(lateral, tangent) * scale });
  };
  const p = foldedTangent(start.at, oldStart);
  const q = foldedTangent(end.at, oldEnd);
  if (dot(p, q) < 0) return;
  const average = unit({ x: p.x + q.x, y: p.y + q.y });
  const unfold = (at: Point) => {
    const { radial, lateral, scale } = axes(at);
    return unit(offset(offset({ x: 0, y: 0 }, radial, average.x), lateral, average.y / scale));
  };
  const startTangent = unfold(start.at);
  const endTangent = unfold(end.at);
  const theLeg = toward === 'start' ? A : B;
  const axis = unit(delta(tip, theLeg.at));
  const other = unit(delta(tip, theLeg === A ? B.at : A.at));
  const tangent = theLeg === start ? startTangent : endTangent;
  const reflected = offset(offset({ x: 0, y: 0 }, axis, 2 * dot(tangent, axis)), tangent, -1);
  const bisector = { x: axis.x + other.x, y: axis.y + other.y };
  const divisor = cross(bisector, reflected);
  if (Math.abs(divisor) < 1e-6) return;
  const peak = offset(tip, bisector, cross(delta(tip, theLeg.at), reflected) / divisor);
  if (dist(peak, lerp(start.at, end.at, 0.5)) > dist(start.at, end.at)) return;
  const firstCurve = smoothSpan(before.at, before.tangent, start.at, startTangent);
  const lastCurve = smoothSpan(end.at, endTangent, after.at, after.tangent);
  const cap = [start.at, peak, end.at];
  const remaining = rest - before.distance - after.distance;
  const ring = [...firstCurve, peak, ...lastCurve, ...arcInterior(rim, after.station, remaining)];
  if (ringSelfIntersects(ring)) return;
  const preview = foldDartOutline(ring, tip, feet, toward);
  if (!preview) return;
  if (signedArea(points) < 0) ring.reverse();
  return { cap, cutOutline: ring };
}
