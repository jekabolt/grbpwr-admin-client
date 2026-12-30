import { dist, lerp, pointAt, project, pathOf, type Path } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import type { Station } from './contour-geometry';
import { edgeLengthSpan } from './edge-length';

import { node, sampleNodes, type Knot, type PathNode } from './desk-path';
export type { Knot } from './desk-path';
export type Guide = { at: Point; label: string; key: string; origin?: Point };
export const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
export const plus = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (p: Point, k: number) => ({ x: p.x * k, y: p.y * k });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export function direction(p: Point) {
  return scale(p, 1 / (Math.hypot(p.x, p.y) || 1));
}
export function normalAt(path: Path, s: number) {
  const v = direction(minus(pointAt(path, s + 0.25), pointAt(path, s - 0.25)));
  return { x: v.y, y: -v.x };
}
export function linePath(points: readonly Point[]) {
  const path = pathOf(points, false);
  if (!path) throw new Error('Choose a longer section.');
  return path;
}
export function sectionOf(path: Path, lo: number, hi: number) {
  return linePath([
    pointAt(path, lo),
    ...path.pts.filter((_, i) => path.cum[i]! > lo && path.cum[i]! < hi),
    pointAt(path, hi),
  ]);
}

// Distances in this resolver are screen distances. Hysteresis belongs to
// one gesture only. Snapping does not create permanent constraints.
export function guideAt(
  p: Point,
  unit: number,
  previous: string | undefined,
  anchors: readonly Point[],
  origin?: Point,
  tangent?: Point,
  targets: readonly Guide[] = [],
) {
  let best: Guide | undefined,
    score = Infinity;
  function offer(g: Guide, rank: number, radius = 8) {
    const held = g.key === previous;
    const d = dist(p, g.at) / unit;
    if (d > radius * (held ? 1.65 : 1)) return;
    const value = rank + d - (held ? 12 : 0);
    if (value < score) {
      score = value;
      best = g;
    }
  }
  for (const target of targets) offer(target, -12, 10);
  for (const [i, a] of anchors.entries()) {
    if (a !== origin) offer({ at: a, label: 'Point', key: 'point' + i }, -8);
    offer({ at: { x: a.x, y: p.y }, origin: a, label: 'Vertical', key: 'x' + i }, 4);
    offer({ at: { x: p.x, y: a.y }, origin: a, label: 'Horizontal', key: 'y' + i }, 4);
  }
  if (origin && tangent && Math.hypot(tangent.x, tangent.y) > 1e-5) {
    const t = direction(tangent);
    for (const [label, axis] of [
      ['Tangent', t],
      ['Perpendicular', { x: -t.y, y: t.x }],
    ] as const) {
      const at = plus(origin, scale(axis, dot(minus(p, origin), axis)));
      if (dist(origin, at) > unit * 8) offer({ at, origin, label, key: label }, 0);
    }
  }
  return best;
}
export function midpointSnap(s: number, total: number, unit: number, held: boolean) {
  return Math.abs(s - total / 2) <= unit * (held ? 17 : 10) ? total / 2 : s;
}

export function throughKnots(knots: readonly Knot[], closed = false): Knot[] {
  return knots.map((p, i) => {
    if (p.tangent || p.incoming || p.outgoing || (!closed && (i === 0 || i === knots.length - 1)))
      return p;
    const a = knots[(i + knots.length - 1) % knots.length]!,
      b = knots[(i + 1) % knots.length]!;
    return { ...p, tangent: scale(direction(minus(b, a)), Math.min(dist(a, p), dist(p, b)) / 3) };
  });
}
export function penPath(knots: readonly Knot[], smooth: boolean) {
  const nodes = smooth ? throughKnots(knots) : knots;
  return sampleNodes(nodes.map(node));
}

// A cubic falloff pins both ends, including the derivative. The grabbed
// material station travels the full normal component, independent of zoom.
function bendStations(path: Path, center: number) {
  const samples = new Set([...path.cum, center]);
  for (let j = 1; j < 48; j++) samples.add((path.total * j) / 48);
  return [...samples].sort((a, b) => a - b);
}
export function bendPath(path: Path, at: number, offset: number) {
  const center = Math.min(path.total * 0.95, Math.max(path.total * 0.05, at));
  const n = normalAt(path, center);
  return bendStations(path, center).map((s) => {
    const u = s <= center ? s / center : (path.total - s) / (path.total - center);
    return plus(pointAt(path, s), scale(n, offset * u * u * (3 - 2 * u)));
  });
}
export function simplifyStroke(raw: readonly Point[], tolerance: number) {
  if (raw.length < 2) return [...raw];
  const keep = new Set([0, raw.length - 1]),
    stack = [[0, raw.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const a = raw[i]!,
      b = raw[j]!,
      v = minus(b, a),
      d = dot(v, v) || 1;
    let index = -1,
      worst = tolerance;
    for (let k = i + 1; k < j; k++) {
      const p = raw[k]!,
        f = Math.max(0, Math.min(1, dot(minus(p, a), v) / d));
      const error = dist(p, lerp(a, b, f));
      if (error > worst) {
        index = k;
        worst = error;
      }
    }
    if (index > i) {
      keep.add(index);
      stack.push([i, index], [index, j]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => raw[i]!);
}
export function freehand(raw: readonly Point[], tolerance: number) {
  const knots = simplifyStroke(raw, tolerance);
  if (knots.length > 256) throw new Error('Use a shorter stroke or more smoothing.');
  const line = penPath(knots, true),
    path = linePath(line);
  let deviation = 0;
  for (const p of raw) deviation = Math.max(deviation, project(path, p).d);
  return { line, deviation, knots };
}
export function cutForNotch(path: Path, s: number, cut: readonly Point[]) {
  const at = pointAt(path, s);
  const ring = linePath([...cut, cut[0]!]);
  // A variable allowance can make the closest cut point slide along
  // the seam. Correct that drift by measuring back on the stitch path.
  let query = at;
  for (let i = 0; i < 8; i++) {
    const onCut = pointAt(ring, project(ring, query).s);
    const recovered = project(path, onCut).s;
    if (Math.abs(recovered - s) < 0.01) return onCut;
    query = plus(query, minus(at, pointAt(path, recovered)));
  }
  throw new Error('Cannot place the notch here. Move it away from the corner.');
}

// A line is reusable only when both of its ends identify the same selected run.
// Keep its source intact and seat the replacement exactly on the material.
export function internalReplacement(path: Path, points: readonly Point[]) {
  if (points.length < 2) return;
  const a = project(path, points[0]!),
    b = project(path, points.at(-1)!);
  if (Math.max(a.d, b.d) > 0.5 || Math.abs(a.s - b.s) < 1) return;
  const lo = Math.min(a.s, b.s),
    hi = Math.max(a.s, b.s);
  const line = points.slice();
  if (a.s > b.s) line.reverse();
  line[0] = pointAt(path, lo);
  line[line.length - 1] = pointAt(path, hi);
  return { lo, hi, line };
}

export type ShapeEdit = {
  kind: 'reshape';
  start: string;
  end: string;
  sewing: boolean;
  seed: string;
  lo: number;
  hi: number;
  points: Point[];
  keepLength?: boolean;
  nativeBend?: boolean;
  // Calculated blends keep an explicit correspondence with the unmodified edge.
  sourceMm?: number[];
  nodes?: PathNode[];
};
// Pull an authored cubic by translating its two controls with least
// squared displacement. Its parameter samples, IDs and end anchors stay put.
export function bendCubic(path: Path, grip: number, offset: number) {
  const n = path.pts.length - 1;
  const i = Math.max(
    1,
    path.cum.findIndex((s) => s >= grip),
  );
  const f = (grip - path.cum[i - 1]!) / (path.cum[i]! - path.cum[i - 1]!);
  const weight = (j: number) => {
    const t = j / n;
    return [3 * t * (1 - t) * (1 - t), 3 * t * t * (1 - t)] as const;
  };
  const [a, b] = weight(i - 1),
    [c, d] = weight(i);
  const x = a + (c - a) * f,
    y = b + (d - b) * f;
  if (n < 3 || x * x + y * y < 1e-8) throw new Error('Pull farther from the end of the curve.');
  const vector = scale(normalAt(path, grip), offset / (x * x + y * y));
  return path.pts.map((p, j) => {
    const [u, v] = weight(j);
    return plus(p, scale(vector, u * x + v * y));
  });
}
export function shapeStations(vertices: readonly Station[], op: ShapeEdit) {
  const span = edgeLengthSpan(vertices, op.start, op.end);
  if (!span) throw new Error('Reselect the ends of the edge.');
  const original = linePath(span.map((s) => s.pointMm)),
    drawn = linePath(op.points);
  const { lo, hi } = op;
  if (
    original.pts.length !== span.length ||
    lo < 0 ||
    hi > original.total + 1e-5 ||
    hi - lo < 0.5 ||
    dist(pointAt(original, lo), drawn.pts[0]!) > 0.001 ||
    dist(pointAt(original, hi), drawn.pts.at(-1)!) > 0.001
  )
    throw new Error('The pins no longer match the selected edge.');
  if (op.keepLength && Math.abs(drawn.total - hi + lo) > 0.1)
    throw new Error('The locked length would change.');
  if (op.sourceMm) {
    const { sourceMm } = op;
    if (
      sourceMm.length !== op.points.length ||
      lo !== 0 ||
      Math.abs(hi - original.total) > 0.001 ||
      Math.abs(sourceMm[0]!) > 1e-6 ||
      Math.abs(sourceMm.at(-1)! - hi) > 0.001 ||
      sourceMm.some((s, i) => !Number.isFinite(s) || (i > 0 && s <= sourceMm[i - 1]!))
    )
      throw Error('The fitted curve no longer follows this edge.');
    const targets = new Map<string, Point>();
    const extra: { start: string; ratio: number; to: Point }[] = [];
    let j = 0;
    for (let i = 1; i < sourceMm.length; i++) {
      const s = sourceMm[i]!,
        end = original.cum[j + 1]!;
      if (j >= span.length - 1 || s > end + 0.001)
        throw Error('Missing material station in this blend.');
      if (Math.abs(s - end) <= 0.001) {
        j++;
        if (j < span.length - 1) targets.set(span[j]!.vertexId, op.points[i]!);
      } else {
        const at = original.cum[j]!;
        extra.push({ start: span[j]!.vertexId, ratio: (s - at) / (end - at), to: op.points[i]! });
      }
    }
    if (j !== span.length - 1 || extra.length > 512)
      throw Error('Check the fitted curve stations.');
    return { targets, extra };
  }
  if (op.nativeBend) {
    if (lo !== 0 || Math.abs(hi - original.total) > 1e-5 || drawn.pts.length !== span.length)
      throw new Error('Reselect the whole curve.');
    return {
      targets: new Map(span.slice(1, -1).map((p, i) => [p.vertexId, drawn.pts[i + 1]!])),
      extra: [],
    };
  }
  const target = (s: number) =>
    s <= lo || s >= hi
      ? pointAt(original, s)
      : pointAt(drawn, ((s - lo) / (hi - lo)) * drawn.total);
  const breaks = drawn.cum.map((s) => lo + ((hi - lo) * s) / drawn.total);
  const targets = new Map<string, Point>();
  const extra: { start: string; ratio: number; to: Point }[] = [];
  // Keep every original material ID. Subdivide only where the new shape
  // departs from its chord. Do not accumulate samples on successive edits.
  for (let i = 0; i < span.length - 1; i++) {
    const a = original.cum[i]!,
      b = original.cum[i + 1]!;
    if (b <= lo || a >= hi) continue;
    const start = span[i]!.vertexId;
    if (a > lo) targets.set(start, target(a));
    const cuts: number[] = [];
    const divide = (l: number, r: number, depth: number) => {
      if (r - l < 0.4 || depth > 10) return;
      const x = target(l),
        y = target(r);
      let worst = 0.055,
        split = 0;
      // Examine the actual pen knots, including corners between uniform samples.
      let first = 0,
        last = breaks.length;
      while (first < last) {
        const mid = (first + last) >>> 1;
        if (breaks[mid]! <= l) first = mid + 1;
        else last = mid;
      }
      for (let j = first; j < breaks.length && breaks[j]! < r; j++) {
        const s = breaks[j]!;
        const error = dist(drawn.pts[j]!, lerp(x, y, (s - l) / (r - l)));
        if (error > worst) {
          split = s;
          worst = error;
        }
      }
      if (!split) return;
      split = Math.min(r - 0.15, Math.max(l + 0.15, split));
      divide(l, split, depth + 1);
      cuts.push(split);
      divide(split, r, depth + 1);
    };
    const ends = [a, ...[lo, hi].filter((s) => s > a + 0.1 && s < b - 0.1), b];
    for (let j = 1; j < ends.length; j++) {
      divide(ends[j - 1]!, ends[j]!, 0);
      if (j < ends.length - 1) cuts.push(ends[j]!);
    }
    for (const s of cuts) extra.push({ start, ratio: (s - a) / (b - a), to: target(s) });
  }
  if (extra.length > 512) throw new Error('Simplify the line or choose a shorter section.');
  return { targets, extra };
}

// Recover the requested arc length while leaving the grip and both ends
// fixed. Move the two shoulders of the bend, never scale the piece.
export function holdLength(points: readonly Point[], original: Path, grip: number) {
  const target = original.total;
  const shape = linePath(points);
  if (Math.abs(shape.total - target) < 0.015) return points.slice();
  const center = Math.min(target * 0.95, Math.max(target * 0.05, grip));
  const stations = bendStations(original, center);
  if (stations.length !== points.length) throw new Error('Choose a new grip for the length lock.');
  const g = center / target;
  const moved = (amount: number) =>
    points.map((p, i) => {
      const f = stations[i]! / target;
      const u = f < g ? f / g : (1 - f) / (1 - g);
      const weight = 16 * u * u * (1 - u) * (1 - u);
      return plus(p, scale(normalAt(original, f * target), amount * weight));
    });
  const cost = (amount: number) => linePath(moved(amount)).total - target;
  const initial = cost(0);
  for (let v = 0.025; v < target / 2; v *= 1.33) {
    for (const sign of [1, -1]) {
      let a = 0,
        b = sign * v;
      if (cost(b) * initial > 0) continue;
      for (let j = 0; j < 20; j++) {
        const mid = (a + b) / 2;
        if (cost(mid) * initial > 0) a = mid;
        else b = mid;
      }
      return moved(b);
    }
  }
  throw new Error('Cannot keep this length. Reduce the bend or release length.');
}

export function handlePair(
  q: Knot,
  part: string,
  v: Point,
  mode: 'linked' | 'free' | 'aligned',
): Knot {
  const out = q.tangent ?? { x: 0, y: 0 },
    incoming = q.incoming ?? out;
  if (mode === 'linked') return { ...q, tangent: v, incoming: undefined };
  const other = part === 'in' ? out : incoming;
  const mate =
    mode === 'free' || Math.hypot(v.x, v.y) < 1e-6
      ? other
      : scale(direction(v), Math.hypot(other.x, other.y));
  return { ...q, tangent: part === 'in' ? mate : v, incoming: part === 'in' ? v : mate };
}
export function divisionSnap(s: number, total: number, unit: number, last?: string) {
  const picks = [
    ['Midpoint', 0.5],
    ['1/3', 1 / 3],
    ['2/3', 2 / 3],
    ['1/4', 0.25],
    ['3/4', 0.75],
  ] as const;
  return picks
    .flatMap(([label, k]) => {
      const d = k * total,
        held = last === label;
      if ((k !== 0.5 && total / unit < 120) || Math.abs(s - d) > unit * (held ? 14 : 7)) return [];
      return [{ label, d, score: Math.abs(s - d) - (held ? unit * 6 : 0) }];
    })
    .sort((a, b) => a.score - b.score)[0];
}
export function continueStroke(
  arc: Path,
  knots: Knot[],
  smooth: boolean,
  join: boolean,
  border: Path,
) {
  return sampleNodes(continueNodes(arc, knots, smooth, join, border));
}
export function continueNodes(
  arc: Path,
  knots: Knot[],
  smooth: boolean,
  join: boolean,
  border: Path,
) {
  const convert = (nodes: Knot[]) => (smooth ? throughKnots(nodes) : nodes).map(node);
  const start = arc.pts[0]!,
    end = arc.pts.at(-1)!;
  if (!join || !knots.length) return convert([start, ...knots, end]);
  const behind = pointAt(border, (project(border, start).s + border.total - 0.5) % border.total);
  const ahead = pointAt(border, (project(border, end).s + 0.5) % border.total);
  // A hem or underarm corner is deliberate. Do not extend an adjacent
  // seam across a turn of 60° or more. Leave that end of the drawn stroke untouched.
  const inside = Math.min(0.5, arc.total / 3);
  const tangent = (outer: Point, inner: Point) => {
    const onEdge = direction(inner);
    if (Math.hypot(outer.x, outer.y) < 1e-6) return onEdge;
    const adjacent = direction(outer);
    return dot(adjacent, onEdge) > 0.5 ? adjacent : undefined;
  };
  const entry = tangent(minus(start, behind), minus(pointAt(arc, inside), start));
  const exit = tangent(minus(ahead, end), minus(end, pointAt(arc, arc.total - inside)));
  return convert([
    { ...start, tangent: entry && scale(entry, dist(start, knots[0]!) / 3) },
    ...knots,
    { ...end, incoming: exit && scale(exit, dist(knots.at(-1)!, end) / 3) },
  ]);
}
export function guideExtensions(p: Point, lines: readonly Point[][]) {
  return lines.flatMap((points, i) => {
    const start = points[0],
      end = points.at(-1);
    if (!start || !end || dist(start, end) < 0.01) return [];
    const axis = direction(minus(end, start));
    const at = plus(start, scale(axis, dot(minus(p, start), axis)));
    return [{ at, origin: start, key: 'ruler' + i, label: 'Guide extension' }];
  });
}
