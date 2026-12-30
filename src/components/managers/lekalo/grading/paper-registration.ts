import type { ShirtPoint } from '../fixture';
import type { HintLine } from './line-hints';

type Frame = {
  x: number;
  y: number;
  w: number;
  h: number;
  drawing: { cut: readonly ShirtPoint[] };
};

export type Registration = 'center' | 'front' | 'shoulder' | 'hem' | [number, number];

// A temporary registration changes only the SVG translations. Fit the union
// around the common origin, keeping both patterns at the same physical scale.
export function registerFrames<T extends Frame>(
  frames: (T | undefined)[],
  pins: (ShirtPoint | undefined)[],
) {
  const [a, b] = frames;
  const [p, q] = pins;
  if (!a || !b || !p || !q) return { frames, origin: undefined };
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const [frame, pin] of [
    [a, p],
    [b, q],
  ] as const) {
    for (const point of frame.drawing.cut) {
      const x = point.x - pin.x,
        y = pin.y - point.y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return { frames, origin: undefined };
  const move = (frame: T, pin: ShirtPoint) => ({
    ...frame,
    x: pin.x + cx,
    y: -pin.y + cy,
    w: right - left + 10,
    h: bottom - top + 10,
  });
  return { frames: [move(a, p), move(b, q)], origin: { x: -cx, y: -cy } };
}

// The two previews preserve source order inside one size. Never use that
// order to infer a correspondence between sizes. A V has one shared centre.
export function registrationMarks(
  marks: readonly { seg: readonly ShirtPoint[] }[],
  lines: HintLine[],
) {
  const seen = new Set<HintLine['points']>();
  return marks.flatMap(({ seg }, id) => {
    const matches = lines.filter((l) => l.target === seg);
    if (matches.length !== 1) return [];
    const { points, label } = matches[0];
    const point = points[points.length - 1];
    if (!point || seen.has(points)) return [];
    seen.add(points);
    return [{ id, point, label, points }];
  });
}
