export type FoldPoint = readonly [number, number];
export type PosePoint = readonly [number, number, number];
export type FoldAxis = readonly [FoldPoint, FoldPoint];
export type KnifePleat = Readonly<{ outer: FoldAxis; inner: FoldAxis }>;

const subtract = (a: PosePoint, b: PosePoint): PosePoint => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: PosePoint, b: PosePoint) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: PosePoint, b: PosePoint): PosePoint => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const point3 = ([x, y]: FoldPoint): PosePoint => [x, y, 0];
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Rotate a true material point around a crease without changing its source coordinates. */
export function rotateAroundCrease(point: PosePoint, axis: FoldAxis, theta: number): PosePoint {
  const base = point3(axis[0]);
  const rawAxis = subtract(point3(axis[1]), base);
  const length = Math.hypot(...rawAxis);
  if (length < 1e-8) throw new Error('Degenerate cloth crease.');
  const direction: PosePoint = [rawAxis[0] / length, rawAxis[1] / length, rawAxis[2] / length];
  const r = subtract(point, base),
    p = cross(direction, r),
    c = Math.cos(theta),
    s = Math.sin(theta),
    x = (1 - c) * dot(direction, r);
  return [
    base[0] + c * r[0] + s * p[0] + x * direction[0],
    base[1] + c * r[1] + s * p[1] + x * direction[1],
    base[2] + c * r[2] + s * p[2] + x * direction[2],
  ];
}

const xAtY = ([a, b]: FoldAxis, y: number) => a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);

export function insidePleatReturn(point: FoldPoint, pleat: KnifePleat) {
  return point[0] < xAtY(pleat.outer, point[1]) && point[0] >= xAtY(pleat.inner, point[1]);
}

/**
 * Pose the single continuous cloth in a knife pleat. Native rest coordinates
 * stay on the original cut. The middle return rises between the outer fold
 * and the backing, while the other side follows the second fold.
 * Chart Z is outward toward the viewer when the back faces the camera.
 */
export function foldAuthoredKnifePleat(
  point: FoldPoint,
  { outer, inner }: KnifePleat,
  position: PosePoint = point3(point),
  angleDeg = 156,
): PosePoint {
  if (point[0] >= xAtY(outer, point[1])) return position;
  const footY = (outer[0][1] + inner[0][1]) / 2;
  const fold =
    ((angleDeg * Math.PI) / 180) * smooth(Math.max(0, Math.min(1, (point[1] - footY) / 85)));
  if (point[1] >= footY && point[0] >= xAtY(inner, point[1]))
    return rotateAroundCrease(position, outer, fold);
  return rotateAroundCrease(rotateAroundCrease(position, inner, -fold), outer, fold);
}
