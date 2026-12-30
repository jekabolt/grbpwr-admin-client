import { node } from './desk-path';
import { dist, lerp, pointAt, project, type Path } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  bendCubic,
  bendPath,
  freehand,
  holdLength,
  linePath,
  normalAt,
  throughKnots,
  type Knot,
} from './hand-geometry';
import {
  add,
  closed,
  editablePath,
  lineControls,
  splitEdge,
  sub,
  tangents,
  times,
  vector,
} from './internal-geometry';
import {
  internalCurveSamplesPerSegment as samples,
  markPath,
  maximumPatternMarkPoints,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';

export type Span = { lo: number; hi: number };
export type Trial =
  | { kind: 'bend'; at: number; offset: number; lock: boolean }
  | { kind: 'pen'; knots: Knot[]; smooth: boolean }
  | { kind: 'trace'; stroke: Point[]; tolerance: number };
export function pathModel(f: ShirtFixture, source: PatternMark) {
  const mark = editablePath(f, source);
  if (
    !['line', 'polygon'].includes(mark.mode) ||
    mark.internalRecipe?.kind === 'topstitch' ||
    mark.internalRecipe?.kind === 'pleat'
  )
    throw Error('Choose an editable path.');
  const path = linePath(markPath(f, mark));
  const { incoming, outgoing } = tangents(mark);
  const count = mark.points.length;
  const edges = closed(mark) ? count : count - 1;
  const breaks = [0];
  for (let i = 0; i < edges; i++) {
    const size = outgoing[i] || incoming[(i + 1) % count] ? samples : 1;
    breaks.push(breaks[i]! + size);
  }
  if (breaks[edges] !== path.pts.length - 1)
    throw Error('Resolve overlapping points before reshaping.');
  return { path, mark, stations: breaks.map((i) => path.cum[i]!), breaks };
}
export type Model = ReturnType<typeof pathModel>;
export function edgeAtStation(model: Model, s: number) {
  const { path, stations, breaks } = model;
  const edge = Math.max(0, stations.findIndex((v, i) => i > 0 && v >= s - 1e-7) - 1);
  const first = breaks[edge]!,
    end = breaks[edge + 1]!;
  let i = first;
  while (i + 1 < end && path.cum[i + 1]! < s) i++;
  const t = (s - path.cum[i]!) / (path.cum[i + 1]! - path.cum[i]!);
  return { edge, t: Math.max(0, Math.min(1, (i - first + t) / (end - first))) };
}
export function splitNear(f: ShirtFixture, m: PatternMark, at: Point) {
  const model = pathModel(f, m);
  const { s } = project(model.path, at);
  if (model.stations.some((v) => Math.abs(v - s) < 0.05))
    throw Error('Choose a location between two points.');
  const { edge, t } = edgeAtStation(model, s);
  return { mark: splitEdge(f, model.mark, edge, t), index: edge + 1 };
}
export function edgeRange(model: Model, i: number): Span {
  const k = Math.max(0, Math.min(i, model.stations.length - 2));
  return { lo: model.stations[k]!, hi: model.stations[k + 1]! };
}
// Insert the far pin first. A second split on the same cubic is then
// expressed in its shortened parameter domain, not in chord distance.
function pinned(f: ShirtFixture, model: Model, span: Span) {
  const { lo, hi } = span;
  if (lo < 0 || hi > model.path.total + 0.00001 || hi - lo < 0.5)
    throw Error('Leave at least 0.5 mm between the pins.');
  let m = model.mark;
  const a = edgeAtStation(model, lo),
    b = edgeAtStation(model, hi);
  const start = model.stations.findIndex((v) => Math.abs(v - lo) < 1e-5);
  let end = model.stations.findIndex((v) => Math.abs(v - hi) < 1e-5);
  if (end < 0) {
    m = splitEdge(f, m, b.edge, b.t);
    end = b.edge + 1;
  }
  if (start < 0) {
    const ratio = a.edge === b.edge ? a.t / b.t : a.t;
    m = splitEdge(f, m, a.edge, ratio);
    end++;
  }
  const from = start < 0 ? a.edge + 1 : start;
  const fitted = pathModel(f, m);
  const points = fitted.path.pts.slice(fitted.breaks[from], fitted.breaks[end]! + 1);
  if ((m.pointBindings ?? []).some((b) => b.index > from && b.index < end))
    throw Error(
      'An anchored point lies inside the range. Move a pin to that point or release its anchor.',
    );
  return { m, from, end, path: linePath(points) };
}

// A native cubic keeps its two controls. Recover them from the two
// independent interior samples at t=1/3 and 2/3 of Edit Contour's bend.
function cubic(path: Path, at: number, offset: number): Knot[] {
  const a = path.pts[0]!,
    b = path.pts.at(-1)!;
  const curve =
    path.pts.length === 2
      ? linePath(Array.from({ length: 13 }, (_, i) => lerp(a, b, i / 12)))
      : path;
  const pts = bendCubic(curve, at, offset);
  const n = (pts.length - 1) / 3;
  const x = sub(times(pts[n]!, 27), add(times(a, 8), b));
  const y = sub(times(pts[n * 2]!, 27), add(times(b, 8), a));
  const c = times(sub(times(x, 2), y), 1 / 18),
    d = times(sub(times(y, 2), x), 1 / 18);
  return [
    { ...a, tangent: sub(c, a) },
    { ...b, tangent: sub(b, d) },
  ];
}
// Apply the same smoothstep displacement as Edit Contour at the material
// stations. Its derivative transforms the original incoming and outgoing
// handles independently, so corners and smooth joins survive repeated edits.
function bendSpans(
  f: ShirtFixture,
  pinnedPath: ReturnType<typeof pinned>,
  trial: Extract<Trial, { kind: 'bend' }>,
) {
  let { m, end } = pinnedPath;
  const { path, from } = pinnedPath;
  const grip = path.total * Math.max(0.05, Math.min(0.95, trial.at));
  const axis = normalAt(path, grip);
  let model = pathModel(f, m);
  const start = model.stations[from]!;
  const at = start + grip;
  // Split only at the peak of the falloff, never at render samples.
  if (!model.stations.some((v) => Math.abs(v - at) < 0.05)) {
    const { edge, t } = edgeAtStation(model, at);
    m = splitEdge(f, m, edge, t);
    model = pathModel(f, m);
    end++;
  }
  const center = Math.max(0.001, Math.min(model.stations[end]! - start - 0.001, grip));
  const piece = f.pieces.find((p) => p.pieceId === m.pieceId)!;
  const v = vector(piece, times(axis, trial.offset));
  const original = lineControls(f, m);
  const { incoming, outgoing } = tangents(m);
  const points = m.points.slice();
  const total = model.stations[end]! - start;
  for (let i = from; i <= end; i++) {
    const j = i % points.length;
    const s = model.stations[i]! - start;
    const left = s <= center,
      length = left ? center : total - center;
    const t = (left ? s : total - s) / length;
    const slope = ((left ? 1 : -1) * 6 * t * (1 - t)) / length;
    if (i !== from && i !== end) points[j] = add(points[j]!, times(v, t * t * (3 - 2 * t)));
    for (const side of [-1, 1]) {
      if ((i === from && side === -1) || (i === end && side === 1)) continue;
      const k = (i + side + points.length) % points.length;
      const list = side === 1 ? outgoing : incoming;
      const curved = side === 1 ? outgoing[j] || incoming[k] : incoming[j] || outgoing[k];
      const handle = curved
        ? list[j] ?? { x: 0, y: 0 }
        : vector(piece, times(sub(original[k]!, original[j]!), side / 3));
      const arm = vector(piece, handle, true);
      list[j] = add(handle, times(v, slope * Math.hypot(arm.x, arm.y)));
    }
  }
  const mark = {
    ...m,
    internalRecipe: undefined,
    points,
    incomingTangentFractions: incoming,
    tangentFractions: outgoing,
  };
  const result = pathModel(f, mark);
  const section = linePath(result.path.pts.slice(result.breaks[from], result.breaks[end]! + 1));
  return { mark, section, deviation: undefined, change: section.total - path.total };
}
function draw(path: Path, trial: Trial) {
  const first = path.pts[0]!,
    last = path.pts.at(-1)!;
  if (trial.kind === 'pen') {
    const knots = [first, ...trial.knots, last];
    return trial.smooth ? throughKnots(knots) : knots;
  }
  if (trial.kind === 'trace') {
    if (trial.stroke.length < 3) throw Error('Draw from one pin to the other.');
    const raw = [first, ...trial.stroke.slice(1, -1), last];
    return throughKnots(freehand(raw, trial.tolerance).knots);
  }
  const grip = Math.min(0.95 * path.total, Math.max(0.05 * path.total, trial.at * path.total));
  if (!trial.lock) return cubic(path, grip, trial.offset);
  const bent = bendPath(path, grip, trial.offset);
  const fixed = holdLength(bent, path, grip);
  return fixed.filter((p, i) => !i || dist(p, fixed[i - 1]!) > 1e-6);
}
export function reshape(f: ShirtFixture, model: Model, span: Span, trial: Trial) {
  const fit = pinned(f, model, span);
  const { m, from, end, path } = fit;
  if (trial.kind === 'bend') {
    if (!Number.isFinite(trial.offset) || Math.abs(trial.offset) < 0.00001)
      throw Error('Pull across the line to bend it.');
    if (!trial.lock && end > from + 1) return bendSpans(f, fit, trial);
  }
  const knots: Knot[] = draw(path, trial);
  const piece = f.pieces.find((p) => p.pieceId === m.pieceId)!;
  const points = m.points.slice();
  const { incoming, outgoing } = tangents(m);
  const removed = end - from - 1,
    delta = knots.length - 2 - removed;
  const endIndex = end % points.length;
  const rigid = m.pointBindings?.find((b) => b.translate);
  const shift = rigid
    ? sub(toPieceFraction(piece, lineControls(f, m)[rigid.index]!), points[rigid.index]!)
    : { x: 0, y: 0 };
  const nodes = knots.map(node);
  const tangent = (v?: Point) => (v ? vector(piece, v) : null);
  outgoing[from] = tangent(nodes[0]!.outgoing);
  incoming[endIndex] = tangent(nodes.at(-1)!.incoming);
  const interior = nodes.slice(1, -1);
  points.splice(from + 1, removed, ...interior.map((q) => sub(toPieceFraction(piece, q), shift)));
  incoming.splice(from + 1, removed, ...interior.map((q) => tangent(q.incoming)));
  outgoing.splice(from + 1, removed, ...interior.map((q) => tangent(q.outgoing)));
  if (points.length > maximumPatternMarkPoints)
    throw Error('Too many points. Shorten the range or increase smoothing.');
  if (closed(m) && points.length < 3) throw Error('Keep at least three points on a closed path.');
  const mark: PatternMark = {
    ...m,
    internalRecipe: undefined,
    points,
    tangentFractions: outgoing,
    incomingTangentFractions: incoming,
    pointBindings: m.pointBindings?.map((b) =>
      b.index >= end ? { ...b, index: b.index + delta } : b,
    ),
  };
  const result = pathModel(f, mark);
  const section = linePath(
    result.path.pts.slice(result.breaks[from], result.breaks[end + delta]! + 1),
  );
  if (trial.kind === 'bend' && trial.lock && Math.abs(section.total - (span.hi - span.lo)) > 0.1)
    throw Error('The saved bend would change length by more than 0.1 mm.');
  const deviation =
    trial.kind === 'trace'
      ? trial.stroke.reduce((v, p) => Math.max(v, project(section, p).d), 0)
      : undefined;
  return { mark, section, deviation, change: section.total - (span.hi - span.lo) };
}
export function rangeAtPoint(model: Model, q: Point) {
  return edgeRange(model, edgeAtStation(model, project(model.path, q).s).edge);
}
export function pinPositions(model: Model, span: Span) {
  return [pointAt(model.path, span.lo), pointAt(model.path, span.hi)] as const;
}
