import type { ShirtPoint } from './fixture';
import { seamMix } from './seam-span';

const epsilon = 1e-6;
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(b.x - a.x, b.y - a.y);

export function walkPath(outline: readonly ShirtPoint[]) {
  let length = 0;
  const segments = outline.flatMap((a, index) => {
    const b = outline[(index + 1) % outline.length]!;
    const size = distance(a, b);
    if (size <= epsilon) return [];
    const segment = { a, b, offset: length, size };
    length += size;
    return [segment];
  });
  return length > epsilon ? { segments, length } : undefined;
}

export type WalkPath = NonNullable<ReturnType<typeof walkPath>>;
const wrap = (value: number, length: number) => ((value % length) + length) % length;

export function projectWalkPoint(path: WalkPath, point: ShirtPoint) {
  let closest: { offset: number; gap: number; point: ShirtPoint } | undefined;
  for (const { a, b, offset, size } of path.segments) {
    const ratio = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (size * size)),
    );
    const projected = seamMix(a, b, ratio);
    const gap = distance(projected, point);
    if (!closest || gap < closest.gap)
      closest = { point: projected, gap, offset: offset + ratio * size };
  }
  return closest!;
}

export function pointOnWalkPath(path: WalkPath, offset: number) {
  const normalized = wrap(offset, path.length);
  const edge =
    path.segments.find(({ offset, size }) => offset + size >= normalized) ?? path.segments.at(-1)!;
  return seamMix(edge.a, edge.b, (normalized - edge.offset) / edge.size);
}

/** Trace the actual stations between contacts so tight curves keep their full arclength. */
export function walkGuide(path: WalkPath, start: number, distanceMm: number) {
  const direction = Math.sign(distanceMm);
  const corners = path.segments
    .map(({ offset, a }) => ({
      point: a,
      travelled: wrap(direction * (offset - start), path.length),
    }))
    .filter(({ travelled }) => travelled > epsilon && travelled < Math.abs(distanceMm) - epsilon)
    .sort((a, b) => a.travelled - b.travelled);
  return [
    pointOnWalkPath(path, start),
    ...corners.map(({ point }) => point),
    pointOnWalkPath(path, start + distanceMm),
  ];
}

/** Keep direction continuous when the pointer crosses the beginning of a closed ring. */
export function walkDistance(path: WalkPath, start: number, offset: number, previous: number) {
  const delta = offset - start - previous;
  return previous + wrap(delta + path.length / 2, path.length) - path.length / 2;
}

export function walkTangent(path: WalkPath, offset: number, direction: 1 | -1 = 1) {
  const smoothing = Math.min(1.5, path.length / 20) * direction;
  const a = pointOnWalkPath(path, offset - smoothing);
  const b = pointOnWalkPath(path, offset + smoothing);
  return { x: b.x - a.x, y: b.y - a.y };
}

export function walkAlignment(
  moving: ShirtPoint,
  movingTangent: ShirtPoint,
  fixed: ShirtPoint,
  fixedTangent: ShirtPoint,
  mirrored: boolean,
) {
  const sign = mirrored ? -1 : 1;
  const angle =
    Math.atan2(fixedTangent.y, fixedTangent.x) -
    Math.atan2(movingTangent.y, sign * movingTangent.x);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {
    degrees: (angle * 180) / Math.PI,
    movePoint(point: ShirtPoint): ShirtPoint {
      const x = (point.x - moving.x) * sign;
      const y = point.y - moving.y;
      return { x: fixed.x + x * cosine - y * sine, y: fixed.y + x * sine + y * cosine };
    },
    svg: `translate(${fixed.x} ${-fixed.y}) rotate(${(-angle * 180) / Math.PI}) scale(${sign} 1) translate(${-moving.x} ${moving.y})`,
  };
}
