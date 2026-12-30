import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

export type GradeStack =
  | { kind: 'x' | 'y' | 'xy'; anchor: string }
  | { kind: 'direction' | 'segment'; anchor: string; second: string }
  | { kind: 'center' | 'left' | 'right' | 'top' | 'bottom' };

export type GradeFrame = Readonly<{ cos: number; sin: number; x: number; y: number }>;
export const unstacked: GradeFrame = { cos: 1, sin: 0, x: 0, y: 0 };

export type StackSource = {
  outline: readonly ShirtPoint[];
  anchors: ReadonlyMap<string, ShirtPoint>;
};

export function stackProtects(stack: GradeStack | undefined, pointId: string) {
  return (
    !!stack &&
    'anchor' in stack &&
    (stack.anchor === pointId || ('second' in stack && stack.second === pointId))
  );
}

// A line must be contiguous, monotone and straight. A chord across a
// curved edge can still be used by the independent two-point mode.
export function straightSpan(source: StackSource, first: string, last: string, splitEdge?: number) {
  const a = source.anchors.get(first),
    b = source.anchors.get(last);
  if (!a || !b) return false;
  const length = dist(a, b);
  const { outline } = source;
  const start = outline.indexOf(a);
  if (start < 0 || length < 1e-8) return false;
  const anchors = new Set(source.anchors.values());
  for (const direction of [1, -1]) {
    let prev = 0;
    for (let i = 1; i < outline.length; i++) {
      const index = (start + direction * i + outline.length) % outline.length;
      // Edges use the original winding even when the span is walked backwards.
      // A new grade point breaks adjacency only on the edge being split.
      if (splitEdge === (direction === 1 ? (index + outline.length - 1) % outline.length : index))
        break;
      const p = outline[index];
      if (p === b) return true;
      if (anchors.has(p)) break;
      const x = p.x - a.x,
        y = p.y - a.y;
      const along = (x * (b.x - a.x) + y * (b.y - a.y)) / length;
      const offset = Math.abs(x * (b.y - a.y) - y * (b.x - a.x)) / length;
      if (offset > 1e-6 || along <= prev || along >= length) break;
      prev = along;
    }
  }
  return false;
}

// Walk outwards from the tapped physical edge to the two neighbouring
// grade points. Never match indices between sizes or take a chord across a bend.
export function stackSpanAt(
  source: StackSource,
  edge: { index: number; at: ShirtPoint },
  preferred: string,
) {
  const { outline, anchors } = source;
  const ids = new Map<ShirtPoint, string>();
  for (const [id, p] of anchors) ids.set(p, ids.has(p) ? '' : id);
  const end = (i: number, step: number) => {
    for (let n = 0; n < outline.length; n++) {
      const id = ids.get(outline[(i + step * n + outline.length) % outline.length]);
      if (id !== undefined) return id;
    }
  };
  const a = end(edge.index, -1),
    b = end(edge.index + 1, 1);
  if (!a || !b || !straightSpan(source, a, b) || straightSpan(source, a, b, edge.index)) return;
  const reverse =
    preferred === b ||
    (preferred !== a && dist(edge.at, anchors.get(b)!) < dist(edge.at, anchors.get(a)!));
  return { kind: 'segment' as const, anchor: reverse ? b : a, second: reverse ? a : b };
}

export function stackPoint(frame: GradeFrame, point: ShirtPoint): ShirtPoint {
  const { cos, sin, x, y } = frame;
  return { x: x + point.x * cos - point.y * sin, y: y + point.x * sin + point.y * cos };
}

function bounds(outline: readonly ShirtPoint[]) {
  let left = Infinity,
    bottom = Infinity,
    top = -Infinity,
    right = -Infinity;
  for (const { x, y } of outline) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  return { left, right, bottom, top };
}

// Coordinates in the piece frame are in mm, with positive Y up.
// A missing binding must not put an unrelated vertex under the marker.
export function gradeFrame(
  stack: GradeStack | undefined,
  base: StackSource,
  size: StackSource,
): GradeFrame | undefined {
  if (!stack) return unstacked;
  if (!('anchor' in stack)) {
    if (!base.outline.length || !size.outline.length) return;
    const b = bounds(base.outline),
      s = bounds(size.outline);
    const kind = stack.kind;
    if (kind === 'center')
      return {
        ...unstacked,
        x: (b.left + b.right - s.left - s.right) / 2,
        y: (b.bottom + b.top - s.bottom - s.top) / 2,
      };
    return { ...unstacked, [kind === 'left' || kind === 'right' ? 'x' : 'y']: b[kind] - s[kind] };
  }
  const a = base.anchors.get(stack.anchor),
    p = size.anchors.get(stack.anchor);
  if (!a || !p) return;
  let angle = 0;
  if ('second' in stack) {
    if (
      stack.kind === 'segment' &&
      (!straightSpan(base, stack.anchor, stack.second) ||
        !straightSpan(size, stack.anchor, stack.second))
    )
      return;
    const b = base.anchors.get(stack.second),
      q = size.anchors.get(stack.second);
    if (!b || !q || dist(a, b) < 1e-8 || dist(p, q) < 1e-8) return;
    angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(q.y - p.y, q.x - p.x);
  }
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  return {
    cos,
    sin,
    x: stack.kind === 'y' ? 0 : a.x - cos * p.x + sin * p.y,
    y: stack.kind === 'x' ? 0 : a.y - sin * p.x - cos * p.y,
  };
}

// SVG displays (x, -y). Keep the sign conversion at the boundary, including rotation.
export function stackSvg(frame: GradeFrame) {
  const { cos, sin, x, y } = frame;
  return `matrix(${cos} ${-sin} ${sin} ${cos} ${x} ${-y})`;
}

// Input is a displacement in the displayed piece's axes, after undoing the
// outer camera and piece placement. Do not include translation in a vector.
export function gradeDrag(frame: GradeFrame, delta: ShirtPoint, magnification = 1): ShirtPoint {
  if (!Number.isFinite(magnification) || magnification <= 0)
    throw new RangeError('Invalid lens scale.');
  return {
    x: (frame.cos * delta.x + frame.sin * delta.y) / magnification,
    y: (frame.cos * delta.y - frame.sin * delta.x) / magnification,
  };
}
