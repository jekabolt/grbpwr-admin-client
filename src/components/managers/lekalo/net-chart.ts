import cdt2d, { type Cdt2dEdge, type Cdt2dPoint } from 'cdt2d';
import robustOrientation from 'robust-orientation';

export type NetChartPoint = readonly [number, number];
export type NetChartIndices = readonly [number, number, number];
export type NetChartFace = readonly [NetChartPoint, NetChartPoint, NetChartPoint];
type Weights = readonly [number, number, number];

export type NetChartCorner = Readonly<{
  /** Original, ordered native carrier vertices of this face. */
  vertices: NetChartIndices;
  weights: Weights;
  /** In the original material chart, metres. */
  flat: NetChartPoint;
}>;
export type NetChartTriangle = readonly [NetChartCorner, NetChartCorner, NetChartCorner];
export type NetChart = Readonly<{
  ringM: readonly NetChartPoint[];
  areaM2: number;
  clipFace(vertices: NetChartIndices, flat: NetChartFace): readonly NetChartTriangle[];
}>;

export type NetChartFold = Readonly<{
  /** Axis in the native carrier's already-folded chart, metres. */
  axis: readonly [NetChartPoint, NetChartPoint];
  /** The existing affine map from the left folded chart to unfolded source material. */
  leftSourceTransform: readonly [number, number, number, number, number, number];
}>;

type Bounds = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
type NetCell = Readonly<{ points: NetChartFace; bounds: Bounds }>;

// Negate robust-orientation's clockwise sign so counterclockwise area is positive.
const orient = (a: NetChartPoint, b: NetChartPoint, c: NetChartPoint) =>
  -robustOrientation(a, b, c);
const duplicateDistanceM = 1e-11;
const normalizedWeightEpsilon = 2e-13;

function boundsOf(points: readonly NetChartPoint[]): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

function areaOf(ring: readonly NetChartPoint[]): number {
  const origin = ring[0]!;
  let area = 0;
  for (let i = 1; i + 1 < ring.length; i++) area += orient(origin, ring[i]!, ring[i + 1]!);
  return area / 2;
}

function touches(a: NetChartPoint, b: NetChartPoint, c: NetChartPoint, d: NetChartPoint): boolean {
  const intersectsBounds = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]) =>
    Math.max(a, b) >= Math.min(c, d) && Math.max(c, d) >= Math.min(a, b);
  if (
    !intersectsBounds([a[0], b[0]], [c[0], d[0]]) ||
    !intersectsBounds([a[1], b[1]], [c[1], d[1]])
  )
    return false;
  return (
    Math.sign(orient(a, b, c)) * Math.sign(orient(a, b, d)) <= 0 &&
    Math.sign(orient(c, d, a)) * Math.sign(orient(c, d, b)) <= 0
  );
}

function checkedRing(points: readonly NetChartPoint[]): Cdt2dPoint[] {
  const ring: Cdt2dPoint[] = [];
  const close = (a: NetChartPoint, b: NetChartPoint) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= duplicateDistanceM;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new Error('Invalid sewing chart coordinate.');
    const p: Cdt2dPoint = [x, y];
    if (!ring.length || !close(p, ring.at(-1)!)) ring.push(p);
  }
  if (ring.length > 1 && close(ring[0]!, ring.at(-1)!)) ring.pop();
  if (ring.length < 3 || Math.abs(areaOf(ring)) < 1e-15)
    throw new Error('Sewing chart needs one closed, nondegenerate outline.');
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 0 && j === ring.length - 1) continue;
      if (touches(a, b, ring[j]!, ring[(j + 1) % ring.length]!))
        throw new Error('Sewing chart crosses or touches itself.');
    }
  }
  return ring;
}

function nativeWeights(p: NetChartPoint, [a, b, c]: NetChartFace, twiceArea: number): Weights {
  return [orient(b, c, p) / twiceArea, orient(c, a, p) / twiceArea, orient(a, b, p) / twiceArea];
}

function clipWeightedPolygon(
  polygon: readonly Weights[],
  distance: (weights: Weights) => number,
  nativeAxis?: number,
): Weights[] {
  const result: Weights[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const first = distance(a);
    const second = distance(b);
    if (first >= 0) result.push(a);
    if (!((first < 0 && second > 0) || (first > 0 && second < 0))) continue;
    const total = Math.abs(first) + Math.abs(second);
    const fromA = Math.abs(second) / total;
    const fromB = Math.abs(first) / total;
    const crossing: [number, number, number] = [
      a[0] * fromA + b[0] * fromB,
      a[1] * fromA + b[1] * fromB,
      a[2] * fromA + b[2] * fromB,
    ];
    if (nativeAxis !== undefined) crossing[nativeAxis] = 0;
    result.push(crossing);
  }
  return result;
}

function cornerOf(w: Weights, flat: NetChartFace, vertices: NetChartIndices): NetChartCorner {
  // Numerical noise at an already clipped carrier edge must not leave the face.
  const a = w[0] > normalizedWeightEpsilon ? w[0] : 0;
  const b = w[1] > normalizedWeightEpsilon ? w[1] : 0;
  const c = w[2] > normalizedWeightEpsilon ? w[2] : 0;
  const total = a + b + c;
  if (!Number.isFinite(total) || total <= 0 || Math.min(...w) < -1e-8)
    throw new Error('Could not attach a net vertex to its original cloth triangle.');
  const weights: Weights = [a / total, b / total, c / total];
  const p: NetChartPoint = [
    weights[0] * flat[0][0] + weights[1] * flat[1][0] + weights[2] * flat[2][0],
    weights[0] * flat[0][1] + weights[1] * flat[1][1] + weights[2] * flat[2][1],
  ];
  return { vertices, weights, flat: p };
}

const pointKey = ([x, y]: NetChartPoint) =>
  [Math.round(x / duplicateDistanceM), Math.round(y / duplicateDistanceM)] as const;

function pointInside([x, y]: NetChartPoint, ring: readonly NetChartPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j]!;
    const [bx, by] = ring[i]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function polygonsArea(polygons: readonly (readonly NetChartCorner[])[]): number {
  return polygons.reduce((area, corners) => area + areaOf(corners.map((corner) => corner.flat)), 0);
}

function triangulatePolygon(polygon: readonly NetChartCorner[]): NetChartTriangle[] | undefined {
  const boundary = [...polygon];
  const triangles: NetChartTriangle[] = [];
  while (boundary.length > 3) {
    const ear = boundary.findIndex((b, i) => {
      const a = boundary[(i + boundary.length - 1) % boundary.length]!;
      const c = boundary[(i + 1) % boundary.length]!;
      if (orient(a.flat, b.flat, c.flat) <= 1e-19) return false;
      return !boundary.some(
        (q) =>
          q !== a &&
          q !== b &&
          q !== c &&
          orient(a.flat, b.flat, q.flat) >= -1e-19 &&
          orient(b.flat, c.flat, q.flat) >= -1e-19 &&
          orient(c.flat, a.flat, q.flat) >= -1e-19,
      );
    });
    if (ear < 0) return;
    triangles.push([
      boundary[(ear + boundary.length - 1) % boundary.length]!,
      boundary[ear]!,
      boundary[(ear + 1) % boundary.length]!,
    ]);
    boundary.splice(ear, 1);
  }
  const [a, b, c] = boundary;
  if (!a || !b || !c || orient(a.flat, b.flat, c.flat) <= 1e-19) return;
  triangles.push([a, b, c]);
  return triangles;
}

/** Discard the auxiliary net triangles' diagonals on one original face. */
function mergeCells(
  polygons: readonly (readonly NetChartCorner[])[],
  realRingPoint: ReadonlySet<string>,
): NetChartTriangle[] | undefined {
  const corners: NetChartCorner[] = [];
  const nearby = new Map<string, number[]>();
  const edges = new Map<string, readonly [number, number]>();
  const indexOf = (corner: NetChartCorner) => {
    const [x, y] = pointKey(corner.flat);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of nearby.get(`${x + dx},${y + dy}`) ?? []) {
          const other = corners[i]!.flat;
          if (
            Math.hypot(corner.flat[0] - other[0], corner.flat[1] - other[1]) <= duplicateDistanceM
          )
            return i;
        }
      }
    const key = `${x},${y}`;
    const id = corners.push(corner) - 1;
    const entries = nearby.get(key);
    if (entries) entries.push(id);
    else nearby.set(key, [id]);
    return id;
  };
  for (const polygon of polygons) {
    const ids = polygon.map(indexOf);
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i]!;
      const b = ids[(i + 1) % ids.length]!;
      if (a === b) continue;
      if (edges.delete(`${b},${a}`)) continue;
      if (edges.has(`${a},${b}`)) return;
      edges.set(`${a},${b}`, [a, b]);
    }
  }
  const next = new Map<number, number>();
  for (const [a, b] of edges.values()) {
    if (next.has(a)) return; // touching components need the exact unmerged tessellation
    next.set(a, b);
  }
  const candidates: NetChartTriangle[] = [];
  while (next.size) {
    const first = next.keys().next().value!;
    const loop = [corners[first]!];
    let last = first;
    for (;;) {
      const to = next.get(last);
      if (to === undefined) return;
      next.delete(last);
      if (to === first) break;
      loop.push(corners[to]!);
      last = to;
    }
    if (loop.length < 3) return;
    const outer = loop.filter((current, i) => {
      if (
        realRingPoint.has(pointKey(current.flat).join(',')) ||
        current.weights.some((w) => w === 1)
      )
        return true;
      const a = loop[(i + loop.length - 1) % loop.length]!.flat;
      const b = current.flat;
      const c = loop[(i + 1) % loop.length]!.flat;
      const baseline = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const forward = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      return forward < 0 || Math.abs(orient(a, b, c)) > duplicateDistanceM * baseline;
    });
    const triangles = triangulatePolygon(outer);
    if (!triangles) return;
    candidates.push(...triangles);
  }
  const exactArea = polygonsArea(polygons);
  const area = polygonsArea(candidates);
  if (Math.abs(area - exactArea) > Math.max(1e-14, Math.abs(exactArea) * 1e-8)) return;
  return candidates;
}

/**
 * Intersect independently with each native material triangle. The source chart is
 * never flattened from world positions and no physics or 2D piece data is edited.
 * Common flat points on different sheets remain distinguishable by native support.
 */
export function prepareNetChart(sewingM: readonly NetChartPoint[]): NetChart {
  const ring = checkedRing(sewingM);
  const ringArea = Math.abs(areaOf(ring));
  const boundary: Cdt2dEdge[] = ring.map((_, i) => [i, (i + 1) % ring.length]);
  const cells: NetCell[] = [];
  let cellArea = 0;
  for (const [i, j, k] of cdt2d(ring, boundary, { interior: true, exterior: false })) {
    const a = ring[i]!;
    const b = ring[j]!;
    const c = ring[k]!;
    const area = orient(a, b, c);
    if (!area) continue;
    const points: NetChartFace = area > 0 ? [a, b, c] : [a, c, b];
    cells.push({ points, bounds: boundsOf(points) });
    cellArea += Math.abs(area) / 2;
  }
  if (!cells.length || Math.abs(ringArea - cellArea) > Math.max(1e-13, ringArea * 1e-9))
    throw new Error('Sewing triangulation does not cover its closed material chart.');
  cells.sort((a, b) => a.bounds.minX - b.bounds.minX);
  const edgeBounds = ring
    .map((a, i) => boundsOf([a, ring[(i + 1) % ring.length]!]))
    .sort((a, b) => a.minX - b.minX);
  const actualVertices = new Set(ring.map((p) => pointKey(p).join(',')));

  function clipFace(vertices: NetChartIndices, flat: NetChartFace): readonly NetChartTriangle[] {
    const twiceArea = orient(...flat);
    if (!Number.isFinite(twiceArea) || twiceArea === 0)
      throw new Error('A material triangle has no usable source chart.');
    const bounds = boundsOf(flat);
    let boundaryClose = false;
    for (const e of edgeBounds) {
      if (e.minX > bounds.maxX) break;
      if (e.maxX >= bounds.minX && e.minY <= bounds.maxY && e.maxY >= bounds.minY) {
        boundaryClose = true;
        break;
      }
    }
    if (!boundaryClose) {
      if (!pointInside(flat[0], ring)) return [];
      return [
        [
          { vertices, weights: [1, 0, 0], flat: flat[0] },
          { vertices, weights: [0, 1, 0], flat: flat[1] },
          { vertices, weights: [0, 0, 1], flat: flat[2] },
        ],
      ];
    }
    const polygons: NetChartCorner[][] = [];
    for (const { points, bounds: cell } of cells) {
      if (cell.minX >= bounds.maxX) break;
      if (cell.maxX <= bounds.minX || cell.maxY <= bounds.minY || cell.minY >= bounds.maxY)
        continue;
      let polygon = points.map((p) => nativeWeights(p, flat, twiceArea));
      for (let axis = 0; polygon.length >= 3 && axis < 3; axis++)
        polygon = clipWeightedPolygon(polygon, (w) => w[axis]!, axis);
      if (polygon.length < 3) continue;
      const corners = polygon.map((weights) => cornerOf(weights, flat, vertices));
      if (areaOf(corners.map((corner) => corner.flat)) > 1e-19) polygons.push(corners);
    }
    const fragments =
      mergeCells(polygons, actualVertices) ??
      polygons.flatMap((corners) => {
        const a = corners[0]!;
        const fan: NetChartTriangle[] = [];
        for (let i = 1; i + 1 < corners.length; i++) {
          const b = corners[i]!;
          const c = corners[i + 1]!;
          if (orient(a.flat, b.flat, c.flat) > 1e-19) fan.push([a, b, c]);
        }
        return fan;
      });
    return twiceArea > 0 ? fragments : fragments.map(([a, b, c]) => [a, c, b]);
  }

  return { ringM: ring, areaM2: ringArea, clipFace };
}

/**
 * The old presentation shell has two source charts on opposite sides of its
 * crease. Keep the existing source transform and split faces at the real axis.
 * The returned support still names the one original native triangle.
 */
export function clipFoldedNetFace(
  chart: NetChart,
  vertices: NetChartIndices,
  flat: NetChartFace,
  fold: NetChartFold,
): readonly NetChartTriangle[] {
  const [u, v] = fold.axis;
  if (u[0] === v[0] && u[1] === v[1]) throw new Error('Invalid folded material axis.');
  const sides: Weights = [orient(u, v, flat[0]), orient(u, v, flat[1]), orient(u, v, flat[2])];
  const [a, b, c, d, e, f] = fold.leftSourceTransform;
  const mapLeft = ([x, y]: NetChartPoint): NetChartPoint => [a * x + b * y + c, d * x + e * y + f];
  const originalPositive = orient(...flat) > 0;
  const out: NetChartTriangle[] = [];
  for (const sign of [1, -1]) {
    if (sides.every((value) => sign * value <= 0)) continue;
    const paper: NetChartFace =
      sign > 0 ? [mapLeft(flat[0]), mapLeft(flat[1]), mapLeft(flat[2])] : flat;
    const depth = (w: Weights) => sign * (sides[0] * w[0] + sides[1] * w[1] + sides[2] * w[2]);
    const triangles = chart.clipFace(vertices, paper);
    if (sides.every((value) => sign * value >= 0)) {
      if (orient(...paper) > 0 === originalPositive) out.push(...triangles);
      else out.push(...triangles.map(([p, q, r]): NetChartTriangle => [p, r, q]));
      continue;
    }
    for (const triangle of triangles) {
      const inside = clipWeightedPolygon(
        triangle.map(({ weights }) => weights),
        depth,
      );
      if (inside.length < 3) continue;
      const corners = inside.map((w) => cornerOf(w, paper, vertices));
      const p = corners[0]!;
      for (let i = 1; i + 1 < corners.length; i++) {
        const q = corners[i]!;
        const r = corners[i + 1]!;
        const near = (corner: NetChartCorner) => cornerOf(corner.weights, flat, vertices).flat;
        const actualArea = orient(near(p), near(q), near(r));
        if (Math.abs(actualArea) <= 1e-19) continue;
        out.push(actualArea > 0 === originalPositive ? [p, q, r] : [p, r, q]);
      }
    }
  }
  return out;
}
