import { ringSelfIntersects, ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { splitDraftCutPathV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-cut-geometry-executor-v1';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtPoint } from './fixture';
import { clipCutToSewing } from './cut-seams';
import { pathOf, pointAt, signedArea } from 'lib/grade-map/geom';

export type Slash = readonly [ShirtPoint, ShirtPoint];
export type Opening = 'fan' | 'parallel';
type SpreadOptions = { stationary?: ShirtPoint; fold?: Slash };
const EPS = 1e-5;
const subtract = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const cross = (a: ShirtPoint, b: ShirtPoint) => a.x * b.y - a.y * b.x;
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
export function interpolate(a: ShirtPoint, b: ShirtPoint, t: number) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
function onEdge(p: ShirtPoint, a: ShirtPoint, b: ShirtPoint) {
  const v = subtract(b, a), w = subtract(p, a);
  const length = Math.hypot(v.x, v.y);
  return length > EPS && Math.abs(cross(v, w)) < EPS * length && dot(v, w) >= -EPS && dot(v, w) <= length * length + EPS;
}
function belongs(p: ShirtPoint, ring: readonly ShirtPoint[]) {
  return inside(p, ring) || ring.some((a, i) => onEdge(p, a, ring[(i + 1) % ring.length]!));
}

export function evenlySpacedSlashes(fixed: readonly ShirtPoint[], opening: readonly ShirtPoint[], count: number): Slash[] {
  const first = pathOf(fixed, false), last = pathOf(opening, false);
  if (!first || !last) throw new Error('Pick two measurable edges.');
  if (!Number.isInteger(count) || count < 1 || count > 16) throw new Error('Use 1 to 16 slashes.');
  const reversed = distance(fixed[0]!, opening[0]!) + distance(fixed.at(-1)!, opening.at(-1)!) >
    distance(fixed[0]!, opening.at(-1)!) + distance(fixed.at(-1)!, opening[0]!);
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / (count + 1);
    return [pointAt(first, first.total * t), pointAt(last, last.total * (reversed ? 1 - t : t))];
  });
}

function slashesMeet([a, b]: Slash, [c, d]: Slash) {
  const turn = (p: ShirtPoint, q: ShirtPoint, r: ShirtPoint) => cross(subtract(q, p), subtract(r, p));
  if (onEdge(a, c, d) || onEdge(b, c, d) || onEdge(c, a, b) || onEdge(d, a, b)) return true;
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

export function spreadCrossesPath(slashes: readonly Slash[], path: readonly ShirtPoint[]) {
  return slashes.some((slash) => path.some((point, index) =>
    onEdge(point, ...slash) || (index > 0 && slashesMeet(slash, [path[index - 1]!, point]))));
}

export function fullnessLength(points: readonly ShirtPoint[]) {
  return points.slice(1).reduce((sum, point, i) => sum + distance(points[i]!, point), 0);
}

export function slashesFromEdge(
  ring: readonly ShirtPoint[], edge: readonly ShirtPoint[], count: number,
): Slash[] {
  const v = subtract(edge.at(-1)!, edge[0]!);
  const norm = Math.hypot(v.x, v.y);
  if (norm < 5) throw new Error('Choose a longer edge.');
  const length = fullnessLength(edge);
  const at = (offset: number) => {
    for (let i = 1; i < edge.length; i++) {
      const a = edge[i - 1]!, b = edge[i]!;
      const size = distance(a, b);
      if (size > EPS && offset <= size) return interpolate(a, b, offset / size);
      offset -= size;
    }
    return edge.at(-1)!;
  };
  const origin = at(length / 2);
  const n = { x: -v.y / norm, y: v.x / norm };
  const sign = inside({ x: origin.x + n.x * 0.2, y: origin.y + n.y * 0.2 }, ring) ? 1 : -1;
  const inward = { x: n.x * sign, y: n.y * sign };
  return Array.from({ length: count }, (_, i) => {
    const start = at(length * (i + 0.5) / count);
    let closest = Infinity;
    ring.forEach((a, j) => {
      const segment = subtract(ring[(j + 1) % ring.length]!, a);
      const denominator = cross(inward, segment);
      if (Math.abs(denominator) < EPS) return;
      const offset = subtract(a, start);
      const ray = cross(offset, segment) / denominator;
      const t = cross(offset, inward) / denominator;
      if (ray > EPS && t >= -EPS && t <= 1 + EPS) closest = Math.min(closest, ray);
    });
    if (!Number.isFinite(closest)) throw new Error('A slash could not reach the opposite edge.');
    return [start, { x: start.x + closest * inward.x, y: start.y + closest * inward.y }];
  });
}

export function openSlashes(
  original: readonly ShirtPoint[], slashes: readonly Slash[], width: number, style: Opening,
  sewingOutline?: readonly ShirtPoint[],
  options?: SpreadOptions,
) {
  if (!slashes.length || !Number.isFinite(width) || width <= 0) throw new Error('Enter a positive opening width.');
  if (slashes.some((slash, index) => slashes.slice(0, index).some((other) => slashesMeet(slash, other))))
    throw new Error('The slashes cannot cross or touch.');
  const fold = options?.fold;
  if (fold && spreadCrossesPath(slashes, fold)) throw new Error('Keep the slash ends away from the fold line.');
  const stationary = fold ? interpolate(...fold, 0.5) : options?.stationary;
  if (stationary && !belongs(stationary, original)) throw new Error('Choose a fixed point on the pattern piece.');
  let outline = [...original];
  let sewing = sewingOutline && (Math.sign(signedArea(sewingOutline)) === Math.sign(signedArea(outline))
    ? [...sewingOutline] : [...sewingOutline].reverse());
  let pending = [...slashes];
  const stages: {
    moves: (point: ShirtPoint) => boolean;
    movesAlong: (point: ShirtPoint, toward: ShirtPoint) => boolean;
    transform: (point: ShirtPoint) => ShirtPoint;
  }[] = [];
  let additions: { from: ShirtPoint; to: ShirtPoint; returnFrom: ShirtPoint; returnTo: ShirtPoint }[] = [];
  for (let i = 0; i < pending.length; i++) {
    const [pivot, opens] = pending[i]!;
    const split = splitDraftCutPathV1(outline, [pivot, opens]);
    if (!split.ok) throw new Error(split.detail);
    const holdSecond = stationary && belongs(stationary, split.polygons[1]) && !belongs(stationary, split.polygons[0]);
    if (stationary && onEdge(stationary, pivot, opens)) throw new Error('Pick a point on the panel away from the slash.');
    const fixedIndex = holdSecond ? 1 : 0;
    const fixed = split.polygons[fixedIndex], moving = split.polygons[1 - fixedIndex]!;
    const axis = subtract(opens, pivot);
    const span = Math.hypot(axis.x, axis.y);
    if (style === 'fan' && width >= span * 0.9) throw new Error('Reduce the fan opening.');
    const sign = Math.sign(signedArea(outline)) * (holdSecond ? -1 : 1);
    const angle = sign * 2 * Math.asin(Math.min(1, width / (2 * span)));
    function transform(point: ShirtPoint) {
      if (style === 'parallel') return { x: point.x - axis.y * width * sign / span, y: point.y + axis.x * width * sign / span };
      const offset = subtract(point, pivot);
      const sin = Math.sin(angle), cos = Math.cos(angle);
      return { x: pivot.x + offset.x * cos - offset.y * sin, y: pivot.y + offset.x * sin + offset.y * cos };
    }
    const moves = (point: ShirtPoint) => belongs(point, moving) && !belongs(point, fixed);
    const map = (point: ShirtPoint) => moves(point) ? transform(point) : point;
    pending = pending.map((slash, j) => {
      if (j <= i) return slash;
      if (distance(slash[0], pivot) < EPS || distance(slash[1], opens) < EPS ||
          belongs(slash[0], moving) !== belongs(slash[1], moving))
        throw new Error('Keep the slashes apart so they do not cross.');
      return belongs(interpolate(...slash, 0.5), moving) ? [transform(slash[0]), transform(slash[1])] : slash;
    });
    if (sewing) {
      const path = clipCutToSewing([pivot, opens], sewing);
      const inner = splitDraftCutPathV1(sewing, path);
      if (!inner.ok) throw new Error(inner.detail);
      const innerFixed = inner.polygons[fixedIndex], innerMoving = inner.polygons[1 - fixedIndex]!;
      sewing = [...innerFixed, ...innerMoving.map(transform)];
    }
    const joined = [...fixed, ...moving.map(transform)];
    outline = joined.filter((point, index) => distance(point, joined[(index + 1) % joined.length]!) > EPS);
    if (ringSelfIntersects(outline)) throw new Error('Reduce the opening or move the slashes apart.');
    additions = additions.map((item) => ({
      from: map(item.from), to: map(item.to), returnFrom: map(item.returnFrom), returnTo: map(item.returnTo),
    }));
    additions.push({ from: pivot, to: opens, returnFrom: transform(pivot), returnTo: transform(opens) });
    const movesAlong = (point: ShirtPoint, toward: ShirtPoint) => onEdge(point, pivot, opens)
      ? sign * cross(axis, subtract(toward, point)) > 0
      : moves(point);
    stages.push({ moves, movesAlong, transform });
  }
  if (sewing && (ringSelfIntersects(sewing) || !ringStrictlyInside(sewing, outline)))
    throw new Error('Reduce the opening to keep the sewing line inside the cut outline.');
  return {
    outline,
    sewing,
    additions,
    slashes,
    map: (point: ShirtPoint) => stages.reduce((p, { moves, transform }) => moves(p) ? transform(p) : p, point),
    mapBoundaryEndpoint: (point: ShirtPoint, toward: ShirtPoint) => stages.reduce<readonly [ShirtPoint, ShirtPoint]>(
      ([p, t], { movesAlong, transform }) => movesAlong(p, t) ? [transform(p), transform(t)] : [p, t],
      [point, toward],
    )[0],
    mapWithAnchor: (point: ShirtPoint, anchor: ShirtPoint) => stages.reduce<readonly [ShirtPoint, ShirtPoint]>(
      ([p, a], { moves, transform }) => moves(a) ? [transform(p), transform(a)] : [p, a],
      [point, anchor],
    )[0],
  };
}
