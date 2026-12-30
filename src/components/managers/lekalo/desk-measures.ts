import { dist, lerp, pointAt, project, pathOf, mod } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { stitchStations } from './contour-stitch';
import type { Station } from './contour-geometry';
import { evaluateShirtPom, type ShirtPom } from './points-of-measure';
import { edgeLengthSpan } from './edge-length';

// An exact vertex needs only its own ID. An interior location is a fraction
// of the full material interval, including any subsequently inserted points.
import type { MeasureAnchor, MeasurePart, Watch } from './desk-rule-schema';
export { watchSchema, type MeasureAnchor, type MeasurePart, type Watch } from './desk-rule-schema';
export type MeasureSegment = { pieceId: string; points: Point[]; mm: number; guides?: Point[][] };
export type MeasureValue = { mm: number; segments: MeasureSegment[] };
export type MovingRing = { pieceId: string; sewing: boolean; vertices: readonly Station[] };
export function ringAt(f: ShirtFixture, id: string, sewing: boolean) {
  const piece = f.pieces.find((p) => p.pieceId === id);
  return piece && (sewing ? stitchStations(f, piece) : piece.contours[0].vertices);
}
function rim(ring: readonly Station[]) {
  const points = ring.map((p) => p.pointMm);
  if (!points.length) return;
  const path = pathOf([...points, points[0]!], false);
  if (!path || path.pts.length !== ring.length + 1) return;
  return path;
}
export function stationAnchor(from: string): MeasureAnchor {
  return { from, to: from, ratio: 0 };
}
export function locateMeasure(
  ring: readonly Station[],
  p: Point,
  unit: number,
  corners: ReadonlySet<string>,
) {
  const path = rim(ring);
  if (!path) return;
  const hit = project(path, p);
  if (hit.d > unit * 24) return;
  let near = unit * 9;
  let exact: string | undefined;
  for (const v of ring) {
    if (!corners.has(v.vertexId)) continue;
    const d = dist(v.pointMm, p);
    if (d < near) {
      near = d;
      exact = v.vertexId;
    }
  }
  if (exact) return stationAnchor(exact);
  let i = 0;
  while (i + 1 < ring.length && path.cum[i + 1]! <= hit.s) i++;
  const ratio = (hit.s - path.cum[i]!) / (path.cum[i + 1]! - path.cum[i]!);
  const a = ring[i]!.vertexId,
    b = ring[(i + 1) % ring.length]!.vertexId;
  return ratio < 0.001
    ? stationAnchor(a)
    : ratio > 0.999
      ? stationAnchor(b)
      : { from: a, to: b, ratio };
}
function at(
  ring: readonly Station[],
  path: NonNullable<ReturnType<typeof rim>>,
  key: MeasureAnchor,
) {
  const i = ring.findIndex((v) => v.vertexId === key.from),
    j = ring.findIndex((v) => v.vertexId === key.to);
  if (i < 0 || j < 0) return;
  const s = path.cum[i]!,
    t = path.cum[j]! + (j < i ? path.total : 0);
  return mod(s + (t - s) * key.ratio, path.total);
}
export function anchorPoint(ring: readonly Station[], a: MeasureAnchor) {
  const path = rim(ring);
  if (!path) return;
  const s = at(ring, path, a);
  return s === undefined ? undefined : pointAt(path, s);
}
export function measurePart(
  ring: readonly Station[],
  part: MeasurePart,
): MeasureSegment | undefined {
  const path = rim(ring);
  if (!path) return;
  const { mode, pieceId } = part;
  if (mode === 'width') {
    const y = Math.min(...path.pts.map((p) => p.y)) + (part.level ?? 0);
    const hits: Point[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = path.pts[i]!,
        b = path.pts[i + 1]!;
      if (a.y > y !== b.y > y) hits.push(lerp(a, b, (y - a.y) / (b.y - a.y)));
    }
    hits.sort((a, b) => a.x - b.x);
    if (hits.length !== 2) return;
    return { pieceId, points: hits, mm: dist(hits[0]!, hits[1]!) };
  }
  const a = at(ring, path, part.a),
    b = at(ring, path, part.b);
  if (a === undefined || b === undefined) return;
  const p = pointAt(path, a),
    q = pointAt(path, b);
  if (mode === 'along') {
    if (Math.abs(a - b) < 1e-6) return;
    const start = part.reverse ? b : a,
      end = part.reverse ? a : b;
    const take = (l: number, r: number) =>
      path.pts.filter((_, i) => path.cum[i]! > l && path.cum[i]! < r);
    const between =
      start < end
        ? take(start, end)
        : [...take(start, path.total), ...(end > 0 ? [path.pts[0]!] : []), ...take(0, end)];
    return {
      pieceId,
      mm: mod(end - start, path.total),
      points: [pointAt(path, start), ...between, pointAt(path, end)],
    };
  }
  const tip =
    mode === 'depth' ? { x: q.x, y: p.y } : mode === 'horizontal' ? { x: p.x, y: q.y } : p;
  return {
    pieceId,
    mm: dist(tip, q),
    points: [tip, q],
    guides: mode === 'distance' ? undefined : [[p, tip]],
  };
}
export function readWatch(
  fixture: ShirtFixture,
  watch: Watch,
  poms: readonly ShirtPom[],
  moving?: MovingRing,
): MeasureValue | undefined {
  if (watch.pom) {
    const pom = poms.find((p) => p.id === watch.pom);
    if (!pom || pom.torsoSection || pom.spatial || !pom.parts.length) return;
    try {
      return evaluateShirtPom(fixture, pom, fixture.projection.sizeToken);
    } catch {
      return;
    }
  }
  const segments: MeasureSegment[] = [];
  for (const part of watch.parts) {
    const ring =
      moving?.pieceId === part.pieceId && moving.sewing === part.sewing
        ? moving.vertices
        : ringAt(fixture, part.pieceId, part.sewing);
    const seg = ring && measurePart(ring, part);
    if (!seg) return;
    segments.push(seg);
  }
  if (!segments.length) return;
  return { segments, mm: segments.reduce((n, s) => n + s.mm, 0) };
}

// Follow a freehand preview without preparing a new garment on every sample.
// Interleave original material stations with the drawn samples in arc order.
export function previewRing(
  vertices: readonly Station[],
  start: string,
  end: string,
  lo: number,
  hi: number,
  line: readonly Point[],
) {
  const span = edgeLengthSpan(vertices, start, end);
  const drawn = pathOf(line, false),
    source =
      span &&
      pathOf(
        span.map((v) => v.pointMm),
        false,
      );
  if (!span || !drawn || !source || source.pts.length !== span.length || hi <= lo) return;
  const entries = span.map((v, i) => {
    const s = source.cum[i]!;
    return {
      s,
      v:
        s > lo && s < hi
          ? { ...v, pointMm: pointAt(drawn, ((s - lo) * drawn.total) / (hi - lo)) }
          : v,
    };
  });
  drawn.pts.forEach((pointMm, i) =>
    entries.push({
      s: lo + ((hi - lo) * drawn.cum[i]!) / drawn.total,
      v: { vertexId: 'preview/' + i, pointMm },
    }),
  );
  entries.sort((a, b) => a.s - b.s);
  const merged: Station[] = [];
  for (const { v } of entries) {
    if (merged.length && dist(merged.at(-1)!.pointMm, v.pointMm) < 1e-6) {
      if (!v.vertexId.startsWith('preview/')) merged[merged.length - 1] = v;
    } else merged.push(v);
  }
  const rest = edgeLengthSpan(vertices, end, start)!.slice(1, -1);
  return [...merged, ...rest];
}
