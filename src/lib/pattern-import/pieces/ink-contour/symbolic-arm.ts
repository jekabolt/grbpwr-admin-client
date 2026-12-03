import { clipFill, convexQuad, straightPenOutline } from '../../adapters/pdf/clip-fill';
import type { fitMotif } from '../../sizes/symbol-motif';
import type { SymbolShape } from '../../sizes/printed-glyph';
import type { BoxMm, IRPath, PtMm, WorkBudgetLike } from '../../types';
import { dist, pointInPoly, segNearest } from '../geom';

// Use the target reader's subdivision parameters only. All expected coordinates,
// including cubic control points, come from the fitted legend motif.
function reconstruct(shape: SymbolShape, points: PtMm[]) {
  const out = [points[0]];
  let curve = 0;
  for (let i = 0; i < shape.anchors - 1; i++) {
    const c = shape.curves?.[curve],
      a = points[i],
      b = points[i + 1];
    if (c?.anchor === i) {
      const p = points[shape.anchors + 2 * curve],
        q = points[shape.anchors + 2 * curve + 1];
      curve++;
      for (let j = 1; j < c.steps; j++) {
        const t = j / c.steps,
          u = 1 - t;
        out.push({
          x: u ** 3 * a.x + 3 * t * u * u * p.x + 3 * t * t * u * q.x + t ** 3 * b.x,
          y: u ** 3 * a.y + 3 * t * u * u * p.y + 3 * t * t * u * q.y + t ** 3 * b.y,
        });
      }
    }
    out.push(b);
  }
  return out;
}
function nearBoundary(p: PtMm, ring: PtMm[], closed: boolean) {
  return ring.some(
    (a, i) =>
      (closed || i + 1 < ring.length) && segNearest(p, a, ring[(i + 1) % ring.length]).d <= 0.01,
  );
}
// Compare corresponding positions around both painted boundaries. Between
// consecutive vertex stations both positions interpolate linearly, so testing
// their union also bounds the error between vertices. Clipping may insert an
// extra collinear vertex when the source lands exactly on a mask edge.
function stations(ring: PtMm[]) {
  const at = [0];
  for (let i = 0; i < ring.length; i++) at.push(at[i] + dist(ring[i], ring[(i + 1) % ring.length]));
  const length = at.at(-1)!;
  return {
    at: at.map((v) => v / length),
    position(t: number) {
      t = ((t % 1) + 1) % 1;
      const i = at.findIndex((v, j) => j > 0 && v > t * length) - 1;
      if (i < 0) return ring[0];
      const f = (t * length - at[i]) / (at[i + 1] - at[i]),
        p = ring[i],
        q = ring[(i + 1) % ring.length];
      return { x: p.x + f * (q.x - p.x), y: p.y + f * (q.y - p.y) };
    },
  };
}
function sameBoundary(a: PtMm[], b: PtMm[]) {
  if (a.length < 3 || b.length < 3) return false;
  const x = stations(a),
    y = stations(b);
  return b.some((p, i) => {
    const hit = segNearest(a[0], p, b[(i + 1) % b.length]);
    if (hit.d > 0.01) return false;
    const start = y.at[i] + (y.at[i + 1] - y.at[i]) * hit.u;
    return [1, -1].some((sign) => {
      const ts = [...x.at, ...y.at.map((t) => sign * (t - start))];
      return ts.every((t) => dist(x.position(t), y.position(start + sign * t)) <= 0.01);
    });
  });
}
export function visibleArm(
  marks: { shape: SymbolShape; path: IRPath }[],
  fit: NonNullable<ReturnType<typeof fitMotif>>,
  mask: PtMm[],
  box: BoxMm,
  join: PtMm,
  diagonal: PtMm[],
  direction: PtMm,
  sheet: (p: PtMm) => PtMm,
  budget: WorkBudgetLike,
) {
  const quad = convexQuad(mask);
  if (!quad) return false;
  const { minX: x, minY: y, maxX: r, maxY: t } = box;
  const masks = [
    quad,
    [
      { x, y },
      { x: r, y },
      { x: r, y: t },
      { x, y: t },
    ],
  ];
  let offset = 0,
    reachesJoin = false,
    entersSide = false;
  const station = (p: PtMm) => (p.x - join.x) * direction.x + (p.y - join.y) * direction.y;
  const endOfDiagonal = Math.max(...diagonal.map(station));
  for (const { shape, path } of marks) {
    const pts = reconstruct(
      shape,
      fit.reference.slice(offset, offset + shape.points.length).map(fit.transform),
    );
    offset += shape.points.length;
    const filled = shape.type === 'f';
    if (
      path.unknownFill ||
      path.unknownPaint ||
      (!filled && (shape.type !== 's' || path.closed || path.pts.length !== 2))
    )
      return false;
    const pen = path.motifPen;
    const painted = filled ? pts : pen && straightPenOutline(pts, pen, pen.sagitta);
    const expected = painted && clipFill(painted, masks);
    const seen = filled ? path.visibleFill ?? path.pts : pen?.visible;
    if (!expected || !seen || !expected.length !== !seen.length) return false;
    if (!seen.length) continue;
    budget.spend((seen.length + expected.length) ** 2, 'clipped motif boundaries');
    if (!sameBoundary(expected, seen)) return false;
    const drawn = seen.map(sheet);
    if (drawn.some((p) => station(p) > endOfDiagonal)) entersSide = true;
    if (nearBoundary(join, drawn, true) || pointInPoly(join, drawn)) reachesJoin = true;
  }
  return reachesJoin && entersSide;
}
