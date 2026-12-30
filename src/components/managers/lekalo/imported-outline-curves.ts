import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamEdgeStops } from './seam-span';
import type { WorkspaceOutlineCurve } from './workspace-pieces';

type Piece = ShirtFixture['pieces'][number];
export type CurveControl = 'startControl' | 'endControl';
type PointMap = (point: ShirtPoint) => ShirtPoint;

function boundaryStations(piece: Piece, start: number, end: number) {
  const vertices = piece.contours[0].vertices;
  const count = vertices.length;
  const span = (end - start + count) % count;
  if (span < 3) return;
  const arcAt = (index: number) =>
    vertices[index % count]!.normalizedArc + Math.floor(index / count);
  const length = arcAt(start + span) - arcAt(start);
  if (!(length > 0)) return;
  return Array.from({ length: span + 1 }, (_, step) => ({
    ...vertices[(start + step) % count]!,
    t: (arcAt(start + step) - arcAt(start)) / length,
  }));
}

function controlWeight(t: number, control: CurveControl) {
  return 3 * t * (1 - t) * (control === 'startControl' ? 1 - t : t);
}

function cubicAt(a: ShirtPoint, b: ShirtPoint, c: ShirtPoint, d: ShirtPoint, t: number) {
  const from = (1 - t) ** 3;
  const to = t ** 3;
  const first = controlWeight(t, 'startControl');
  const second = controlWeight(t, 'endControl');
  return {
    x: a.x * from + b.x * first + c.x * second + d.x * to,
    y: a.y * from + b.y * first + c.y * second + d.y * to,
  };
}

function curveBetween(
  stations: NonNullable<ReturnType<typeof boundaryStations>>,
  positions: ReadonlyMap<string, ShirtPoint>,
  authored = false,
): WorkspaceOutlineCurve | undefined {
  const start = stations[0]!;
  const end = stations.at(-1)!;
  const a = positions.get(start.vertexId);
  const d = positions.get(end.vertexId);
  if (!a || !d) return;
  const dx = d.x - a.x;
  const dy = d.y - a.y;
  const span = Math.hypot(dx, dy);
  if (span < 1) return;
  let deviation = 0;
  let xx = 0,
    xy = 0,
    yy = 0;
  let bx = 0,
    by = 0,
    cx = 0,
    cy = 0;
  for (let i = 1; i < stations.length - 1; i++) {
    const { t, vertexId } = stations[i]!;
    const p = positions.get(vertexId);
    if (!p) return;
    const weight = (stations[i + 1]!.t - stations[i - 1]!.t) / 2;
    const u = controlWeight(t, 'startControl');
    const v = controlWeight(t, 'endControl');
    const px = p.x - a.x * (1 - t) ** 3 - d.x * t ** 3;
    const py = p.y - a.y * (1 - t) ** 3 - d.y * t ** 3;
    deviation = Math.max(deviation, Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / span);
    xx += weight * u * u;
    xy += weight * u * v;
    yy += weight * v * v;
    bx += weight * u * px;
    by += weight * u * py;
    cx += weight * v * px;
    cy += weight * v * py;
  }
  const determinant = xx * yy - xy * xy;
  if ((!authored && deviation < 0.2) || determinant <= 1e-10) return;
  const startControl = {
    x: (yy * bx - xy * cx) / determinant,
    y: (yy * by - xy * cy) / determinant,
  };
  const endControl = { x: (xx * cx - xy * bx) / determinant, y: (xx * cy - xy * by) / determinant };
  // A straight or highly irregular arc has no reliable pair of cubic controls to offer.
  if (
    !authored &&
    stations.some(({ t, vertexId }) => {
      const p = positions.get(vertexId)!;
      const q = cubicAt(a, startControl, endControl, d, t);
      return Math.hypot(p.x - q.x, p.y - q.y) > Math.max(2, span * 0.075);
    })
  )
    return;
  return { startId: start.vertexId, endId: end.vertexId, startControl, endControl };
}

export function importedOutlineCurves(original: Piece, displayed: Piece): WorkspaceOutlineCurve[] {
  const vertices = original.contours[0].vertices;
  const corners = seamEdgeStops(original);
  const stops =
    corners.length === vertices.length && vertices.length >= 12
      ? Array.from({ length: 4 }, (_, step) =>
          vertices.findIndex(({ normalizedArc }) => normalizedArc >= step / 4),
        ).filter((index, i, all) => index >= 0 && all.indexOf(index) === i)
      : corners;
  if (stops.length < 2) return [];
  const positions = new Map(
    displayed.contours[0].vertices.map(({ vertexId, pointMm }) => [vertexId, pointMm]),
  );
  return stops.flatMap((start, index) => {
    const stations = boundaryStations(original, start, stops[(index + 1) % stops.length]!);
    const curve = stations && curveBetween(stations, positions);
    return curve ? [curve] : [];
  });
}

export function importedCurvePreview(
  original: Piece,
  displayed: Piece,
  curve: WorkspaceOutlineCurve,
  control: CurveControl,
  point: ShirtPoint,
): string | undefined {
  const vertices = original.contours[0].vertices;
  const start = vertices.findIndex(({ vertexId }) => vertexId === curve.startId);
  const end = vertices.findIndex(({ vertexId }) => vertexId === curve.endId);
  if (start < 0 || end < 0) return;
  const stations = boundaryStations(original, start, end);
  if (!stations) return;
  const positions = new Map(
    displayed.contours[0].vertices.map(({ vertexId, pointMm }) => [vertexId, pointMm]),
  );
  const dx = point.x - curve[control].x;
  const dy = point.y - curve[control].y;
  const coordinates: string[] = [];
  for (const { t, vertexId } of stations) {
    const current = positions.get(vertexId);
    if (!current) return;
    const weight = controlWeight(t, control);
    coordinates.push(`${current.x + dx * weight},${-current.y - dy * weight}`);
  }
  return 'M' + coordinates.join(' L');
}

/** Apply a cubic handle displacement to existing material stations, keeping the sampled
 * source residual and the two endpoints. Nearby features follow the same displacement. */
export function importedCurveDisplacement(
  piece: Piece,
  from: string,
  to: string,
  control: CurveControl,
  delta: ShirtPoint,
  radius: number,
  currentPoint: PointMap,
): PointMap {
  const vertices = piece.contours[0].vertices;
  const start = vertices.findIndex(({ vertexId }) => vertexId === from);
  const end = vertices.findIndex(({ vertexId }) => vertexId === to);
  const stations = start < 0 || end < 0 ? undefined : boundaryStations(piece, start, end);
  if (!stations) throw new Error('The contour span for this curve is no longer available.');
  const boundary = vertices.map(({ pointMm }) => currentPoint(pointMm));
  const affected = stations.map((_, step) => boundary[(start + step) % vertices.length]!);
  const xs = affected.map(({ x }) => x);
  const ys = affected.map(({ y }) => y);
  const minX = Math.min(...xs) - radius,
    maxX = Math.max(...xs) + radius;
  const minY = Math.min(...ys) - radius,
    maxY = Math.max(...ys) + radius;
  const segments = boundary.map((a, index) => {
    const b = boundary[(index + 1) % boundary.length]!;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    return {
      a,
      dx,
      dy,
      square: dx * dx + dy * dy,
      step: (index - start + boundary.length) % boundary.length,
    };
  });
  return (point) => {
    if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) return point;
    let distance2 = radius * radius;
    let station: number | undefined;
    for (const { a, dx, dy, square, step } of segments) {
      if (!square) continue;
      const x = point.x - a.x,
        y = point.y - a.y;
      const ratio = Math.max(0, Math.min(1, (x * dx + y * dy) / square));
      const gap2 = (x - ratio * dx) ** 2 + (y - ratio * dy) ** 2;
      if (gap2 >= distance2) continue;
      distance2 = gap2;
      station =
        step < stations.length - 1
          ? stations[step]!.t + ratio * (stations[step + 1]!.t - stations[step]!.t)
          : undefined;
    }
    if (station === undefined) return point;
    const remaining = 1 - Math.sqrt(distance2) / radius;
    const weight = controlWeight(station, control) * remaining * remaining * (3 - 2 * remaining);
    return { x: point.x + weight * delta.x, y: point.y + weight * delta.y };
  };
}

// A drawn curve has uniform cubic samples. Fit the displayed samples with
// that same parameter so the handles stay usable after local point edits.
export function displayedOutlineCurves(
  original: Piece,
  displayed: Piece,
  curves: readonly WorkspaceOutlineCurve[],
) {
  const vertices = original.contours[0].vertices;
  const positions = new Map(displayed.contours[0].vertices.map((v) => [v.vertexId, v.pointMm]));
  return curves.flatMap((curve) => {
    const a = vertices.findIndex((v) => v.vertexId === curve.startId);
    const b = vertices.findIndex((v) => v.vertexId === curve.endId);
    if (a < 0 || b < 0) return [];
    const stations = boundaryStations(original, a, b);
    if (!stations) return [];
    const result = curveBetween(
      stations.map((p, i) => ({ ...p, t: curve.parameters?.[i] ?? i / (stations.length - 1) })),
      positions,
      true,
    );
    return result ? [{ ...result, parameters: curve.parameters }] : [];
  });
}

// Refit both sides of an interior DXF station for this selection only. Retain
// the source arc parameter used by handleMove and never insert a new station.
export function gripsAtStation(
  original: Piece,
  displayed: Piece,
  curves: readonly WorkspaceOutlineCurve[],
  key: string,
) {
  const vertices = original.contours[0].vertices;
  const index = vertices.findIndex((v) => v.vertexId === key);
  if (index < 0) return curves;
  const positions = new Map(displayed.contours[0].vertices.map((v) => [v.vertexId, v.pointMm]));
  return curves.flatMap((curve) => {
    const a = vertices.findIndex((v) => v.vertexId === curve.startId);
    const b = vertices.findIndex((v) => v.vertexId === curve.endId);
    const n = vertices.length;
    if (a < 0 || b < 0 || (index - a + n) % n >= (b - a + n) % n || a === index) return [curve];
    const left = boundaryStations(original, a, index),
      right = boundaryStations(original, index, b);
    const first = left && curveBetween(left, positions, true);
    const second = right && curveBetween(right, positions, true);
    return first && second ? [first, second] : [curve];
  });
}
