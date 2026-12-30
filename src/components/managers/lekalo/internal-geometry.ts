import { dist, lerp, pathOf, pointAt, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  markPath,
  patternBindingReference,
  patternMarkControls,
  toPieceFraction,
  maximumPatternMarkPoints,
  type PatternMark,
} from './pattern-marks';
import { splitNodes } from './desk-path';
import type { PointLineBinding } from './point-line-binding';

export type Piece = ShirtFixture['pieces'][number];
export type Target = { kind: 'whole' } | { kind: 'point' | 'edge' | 'in' | 'out'; index: number };
export const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
export const times = (a: Point, t: number) => ({ x: a.x * t, y: a.y * t });
export const closed = (m: PatternMark) => ['polygon', 'ellipse', 'rectangle'].includes(m.mode);
export function vector(piece: Piece, v: Point, reverse = false) {
  const b = piece.cameraMm,
    w = b.maxX - b.minX,
    h = b.maxY - b.minY;
  return reverse ? { x: v.x * w, y: v.y * h } : { x: v.x / w, y: v.y / h };
}
export function lineControls(f: ShirtFixture, m: PatternMark) {
  return patternMarkControls(f, m).points;
}
function pieceOf(f: ShirtFixture, m: PatternMark) {
  return f.pieces.find((p) => p.pieceId === m.pieceId)!;
}
function coords(p: Piece, points: readonly Point[]) {
  return points.map((q) => toPieceFraction(p, q));
}
export function unbind(f: ShirtFixture, m: PatternMark, index?: number): PatternMark {
  const links = index === undefined ? [] : m.pointBindings?.filter((b) => b.index !== index);
  return {
    ...m,
    points: coords(pieceOf(f, m), lineControls(f, m)),
    pointBindings: links?.length ? links : undefined,
  };
}

// Convert Catmull-Rom to its exact cubic spans only when direct handle
// editing is requested. Keep the two-corner primitives parametric on moves.
export function editablePath(f: ShirtFixture, m: PatternMark): PatternMark {
  if (m.mode === 'curve') {
    const p = lineControls(f, m),
      piece = pieceOf(f, m);
    const ts = p.map((q, i) => vector(piece, times(sub(p[i + 1] ?? q, p[i - 1] ?? q), 1 / 6)));
    return { ...m, mode: 'line', tangentFractions: ts, incomingTangentFractions: ts };
  }
  if (m.mode === 'ellipse' || m.mode === 'rectangle') {
    if (m.pointBindings?.length)
      throw Error('Release the shape anchors before converting to a path.');
    const p = pieceOf(f, m);
    if (m.mode === 'rectangle')
      return { ...m, mode: 'polygon', points: coords(p, markPath(f, m).slice(0, -1)) };
    const [a, b] = m.points,
      rx = (b!.x - a!.x) / 2,
      ry = (b!.y - a!.y) / 2,
      c = lerp(a!, b!, 0.5),
      k = (4 * (Math.SQRT2 - 1)) / 3;
    const points = [
      { x: c.x + rx, y: c.y },
      { x: c.x, y: c.y + ry },
      { x: c.x - rx, y: c.y },
      { x: c.x, y: c.y - ry },
    ];
    const ts = [
      { x: 0, y: k * ry },
      { x: -k * rx, y: 0 },
      { x: 0, y: -k * ry },
      { x: k * rx, y: 0 },
    ];
    return { ...m, mode: 'polygon', points, tangentFractions: ts, incomingTangentFractions: ts };
  }
  return m;
}
export function tangents(m: PatternMark) {
  const outgoing = m.points.map((_, i) => m.tangentFractions?.[i] ?? null);
  const incoming = m.points.map(
    (_, i) => (m.incomingTangentFractions ?? m.tangentFractions)?.[i] ?? null,
  );
  return { incoming, outgoing };
}
export function handles(f: ShirtFixture, mark: PatternMark, index: number) {
  const m = editablePath(f, mark),
    p = pieceOf(f, m),
    v = lineControls(f, m),
    at = v[index];
  if (!at) return [];
  const { incoming, outgoing } = tangents(m);
  return (['in', 'out'] as const).flatMap((kind) => {
    const t = kind === 'in' ? incoming[index] : outgoing[index];
    if (!t || (!closed(m) && (kind === 'in' ? index === 0 : index === v.length - 1))) return [];
    return [{ kind, index, at, end: add(at, times(vector(p, t, true), kind === 'in' ? -1 : 1)) }];
  });
}
export function setCorner(
  f: ShirtFixture,
  mark: PatternMark,
  i: number,
  smooth: boolean,
): PatternMark {
  const m = editablePath(f, mark),
    p = pieceOf(f, m),
    v = lineControls(f, m),
    q = v[i]!;
  const a = v[i - 1] ?? (closed(m) ? v.at(-1)! : q),
    b = v[i + 1] ?? (closed(m) ? v[0]! : q);
  const { incoming, outgoing } = tangents(m);
  const length = dist(a, b);
  if (smooth && length < 0.001) throw Error('Choose a point with distinct neighbours.');
  const t = (n: Point) =>
    smooth && dist(n, q) > 0.001 ? vector(p, times(sub(b, a), dist(n, q) / (3 * length))) : null;
  incoming[i] = t(a);
  outgoing[i] = t(b);
  return {
    ...m,
    internalRecipe: undefined,
    incomingTangentFractions: incoming,
    tangentFractions: outgoing,
  };
}
export function shift(
  f: ShirtFixture,
  mark: PatternMark,
  target: Target,
  delta: Point,
  linked = true,
): PatternMark {
  const p = pieceOf(f, mark),
    d = vector(p, delta),
    n = mark.points.length;
  if (target.kind === 'in' || target.kind === 'out') {
    const m = editablePath(f, mark),
      { incoming, outgoing } = tangents(m),
      i = target.index;
    const [list, peer] = target.kind === 'in' ? [incoming, outgoing] : [outgoing, incoming];
    const v = add(list[i]!, times(d, target.kind === 'in' ? -1 : 1));
    list[i] = v;
    if (linked && peer[i]) {
      const len = (v: Point) => {
        const a = vector(p, v, true);
        return Math.hypot(a.x, a.y);
      };
      if (len(v) > 0.001) peer[i] = times(v, len(peer[i]!) / len(v));
    }
    return {
      ...m,
      internalRecipe: undefined,
      incomingTangentFractions: incoming,
      tangentFractions: outgoing,
    };
  }
  const anchor = mark.pointBindings?.[0];
  if (
    anchor &&
    (mark.stationPair || (anchor.translate && mark.internalRecipe?.kind === 'pocket')) &&
    (target.kind === 'whole' || (target.kind === 'point' && target.index === anchor.index))
  ) {
    if (anchor.level)
      return bind(mark, {
        ...anchor,
        offsetMm: anchor.offsetMm + delta.x,
        level: { ...anchor.level, dropMm: anchor.level.dropMm - delta.y },
      });
    const ref = patternBindingReference(f, mark.pieceId, anchor.reference);
    const path = ref && pathOf(ref.points, false);
    if (!path || !ref) throw Error('The anchor line is missing.');
    const at = add(lineControls(f, mark)[anchor.index]!, delta);
    const projected = nearestStation(ref.points, at);
    return bind(mark, {
      ...anchor,
      station: { unit: 'mm', value: anchor.fromEnd ? path.total - projected.mm : projected.mm },
      offsetMm: mark.stationPair ? 0 : projected.offset,
    });
  }
  const indices = (i: number) =>
    target.kind === 'whole' ||
    target.index === i ||
    (target.kind === 'edge' && (target.index + 1) % n === i);
  if (mark.pointBindings?.some((b) => indices(b.index)))
    throw Error('Adjust the anchor distance or release the link first.');
  return {
    ...mark,
    internalRecipe: target.kind === 'whole' ? mark.internalRecipe : undefined,
    points: mark.points.map((q, i) => (indices(i) ? add(q, d) : q)),
  };
}
export function splitEdge(f: ShirtFixture, mark: PatternMark, i: number, t = 0.5): PatternMark {
  const m = editablePath(f, mark),
    n = m.points.length,
    p = pieceOf(f, m);
  if (n >= maximumPatternMarkPoints || i < 0 || i >= n - (closed(m) ? 0 : 1) || !(t > 0 && t < 1))
    throw Error('Choose a divisible segment.');
  const j = (i + 1) % n,
    points = m.points.slice(),
    resolved = coords(p, lineControls(f, m)),
    a = resolved[i]!,
    b = resolved[j]!;
  const { incoming, outgoing } = tangents(m);
  const split = splitNodes(
    [
      { ...a, outgoing: outgoing[i] ?? undefined },
      { ...b, incoming: incoming[j] ?? undefined },
    ],
    0,
    t,
  );
  const at = split[1]!;
  outgoing[i] = split[0]!.outgoing ?? null;
  incoming[j] = split[2]!.incoming ?? null;
  const left = at.incoming ?? null,
    right = at.outgoing ?? null;
  const translation = m.pointBindings?.some((b) => b.translate)
    ? sub(a, points[i]!)
    : { x: 0, y: 0 };
  points.splice(i + 1, 0, sub(at, translation));
  incoming.splice(i + 1, 0, left);
  outgoing.splice(i + 1, 0, right);
  return {
    ...m,
    internalRecipe: undefined,
    points,
    incomingTangentFractions: incoming,
    tangentFractions: outgoing,
    pointBindings: m.pointBindings?.map((b) => (b.index > i ? { ...b, index: b.index + 1 } : b)),
  };
}
export function removeNode(mark: PatternMark, i: number): PatternMark {
  if (mark.points.length <= (closed(mark) ? 3 : 2))
    throw Error('Keep at least two points on a line and three on a shape.');
  if (mark.pointBindings?.some((b) => b.index === i)) throw Error('Release this point first.');
  const omit = <T>(a?: readonly T[]) => a?.filter((_, j) => j !== i);
  return {
    ...mark,
    internalRecipe: undefined,
    points: omit(mark.points)!,
    incomingTangentFractions: omit(mark.incomingTangentFractions),
    tangentFractions: omit(mark.tangentFractions),
    pointBindings: mark.pointBindings?.map((b) => (b.index > i ? { ...b, index: b.index - 1 } : b)),
  };
}
export function bind(m: PatternMark, b: PointLineBinding): PatternMark {
  const other = m.pointBindings?.filter((v) => v.index !== b.index) ?? [];
  if (other.some((v) => v.translate) || (b.translate && other.length))
    throw Error('A rigid shape can have only one anchor.');
  return { ...m, pointBindings: [...other, b] };
}
export function nearestStation(points: readonly Point[], at: Point) {
  const path = pathOf(points, false);
  if (!path) throw Error('The reference has no length.');
  const { s, d } = project(path, at),
    a = pointAt(path, s - 0.02),
    b = pointAt(path, s + 0.02);
  const cross = (b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x);
  return { mm: s, ratio: s / path.total, offset: (cross < 0 ? -1 : 1) * d, d };
}

// Scale uniformly around a fixed end. This also scales absolute cubic handle vectors.
export function setPathLength(
  f: ShirtFixture,
  m: PatternMark,
  mm: number,
  fromEnd = false,
): PatternMark {
  if (m.pointBindings?.length || m.internalRecipe)
    throw Error('Use the dimensions of the anchored construction.');
  const path = pathOf(markPath(f, m), false);
  if (!path || !Number.isFinite(mm) || mm <= 0) throw Error('Enter a positive length.');
  const fixed = fromEnd && !closed(m) ? m.points.at(-1)! : m.points[0]!;
  const factor = mm / path.total;
  const scaled = (v: Point | null) => (v ? times(v, factor) : null);
  return {
    ...m,
    points: m.points.map((p) => add(fixed, times(sub(p, fixed), factor))),
    tangentFractions: m.tangentFractions?.map(scaled),
    incomingTangentFractions: m.incomingTangentFractions?.map(scaled),
  };
}

export function transformLine(
  f: ShirtFixture,
  m: PatternMark,
  angle: number,
  mirror = false,
  pivot?: Point,
  scale = 1,
): PatternMark {
  if (m.pointBindings?.length) throw Error('Release anchors before rotating or reflecting a line.');
  const piece = pieceOf(f, m);
  const mark = angle && ['ellipse', 'rectangle'].includes(m.mode) ? editablePath(f, m) : m;
  const nodes = lineControls(f, mark);
  const center = pivot ?? times(nodes.reduce(add, { x: 0, y: 0 }), 1 / nodes.length);
  const a = (angle * Math.PI) / 180;
  const rotate = ({ x, y }: Point) =>
    times(
      {
        x: (mirror ? -x : x) * Math.cos(a) - y * Math.sin(a),
        y: (mirror ? -x : x) * Math.sin(a) + y * Math.cos(a),
      },
      scale,
    );
  const vectors = (ts: PatternMark['tangentFractions']) =>
    ts?.map((t) => t && vector(piece, rotate(vector(piece, t, true))));
  return {
    ...mark,
    internalRecipe:
      mark.internalRecipe?.kind === 'pocket' && !mirror
        ? {
            ...mark.internalRecipe,
            width: mark.internalRecipe.width * scale,
            height: mark.internalRecipe.height * scale,
            corner: mark.internalRecipe.corner * scale,
            angle: mark.internalRecipe.angle + angle,
          }
        : undefined,
    points: coords(
      piece,
      nodes.map((p) => add(center, rotate(sub(p, center)))),
    ),
    tangentFractions: vectors(mark.tangentFractions),
    incomingTangentFractions: vectors(mark.incomingTangentFractions),
  };
}
