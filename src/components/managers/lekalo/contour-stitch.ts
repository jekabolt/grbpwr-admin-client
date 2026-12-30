import { patternImportDxfPhaseECadTablePieceKeyV1 } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { CadTableNotch } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { allowanceStations } from './seam-allowance';
import { contourMove, type Station, type ContourMove } from './contour-geometry';
import { edgeLengthDisplacement } from './edge-length';

type Piece = ShirtFixture['pieces'][number];

export function stitchStations(fixture: ShirtFixture, piece: Piece) {
  const ring = piece.contours[0].vertices;
  const table = fixture.tableProjection.pieces.find((p) => p.pieceId === piece.pieceId);
  const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  const sewing = fixture.pieceFeatures.get(key)?.seamAllowance?.sewing;
  const stations = allowanceStations(table, ring, sewing);
  // A generated allowance on a net pattern already uses the material IDs.
  if (
    stations === ring ||
    stations.length < 3 ||
    (stations.length === ring.length &&
      stations.every((s, i) => dist(s.pointMm, ring[i]!.pointMm) < 1e-6) &&
      !table?.contours.some(
        (c) =>
          c.role === 'sewing-boundary' && c.closed && c.vertices[0]?.vertexId !== ring[0]?.vertexId,
      ))
  )
    return;
  return stations;
}

export function stitchPiece(fixture: ShirtFixture, piece: Piece): Piece | undefined {
  const stations = stitchStations(fixture, piece);
  if (!stations) return;
  const contour = piece.contours[0];
  let total = 0;
  const arcs = stations.map(({ pointMm }, i) => {
    const start = total;
    total += dist(pointMm, stations[(i + 1) % stations.length]!.pointMm);
    return start;
  });
  const vertices = stations.map((s, i) => ({
    ...contour.vertices[0]!,
    ...s,
    ordinal: i,
    normalizedArc: arcs[i]! / total,
  }));
  return { ...piece, total, contours: [{ ...contour, vertices }] };
}

const minus = (p: Point, q: Point) => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y;
const cross = (p: Point, q: Point) => p.x * q.y - p.y * q.x;
const unit = (a: Point, b: Point) => {
  const d = dist(a, b);
  if (d < 1e-8) throw new Error('Leave space between adjacent stitch points.');
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};
const lerp = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

// Use the original local offset, including variable widths, clipped corners
// and zero-width folds. The rings need not share winding, count or start.
function foot(p: Point, ring: readonly Point[]) {
  let seg = 0,
    t = 0,
    d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    const x = b.x - a.x,
      y = b.y - a.y,
      l = x * x + y * y;
    if (l < 1e-16) continue;
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / l));
    const r = (p.x - a.x - x * u) ** 2 + (p.y - a.y - y * u) ** 2;
    if (r < d) {
      seg = i;
      t = u;
      d = r;
    }
  }
  return { seg, t, d };
}

export function bindCut(cut: readonly Point[], before: readonly Point[]) {
  const links = cut.map((p) => foot(p, before));
  return (after: readonly Point[]) => rebuildCut(cut, before, after, links);
}

export function rebuildCut(
  cut: readonly Point[],
  before: readonly Point[],
  after: readonly Point[],
  links?: readonly ReturnType<typeof foot>[],
) {
  if (before.length !== after.length || before.length < 3)
    throw new Error('The stitch contour has changed.');
  const n = before.length;
  const moved = cut.map((p, index) => {
    const { seg: i, t } = links?.[index] ?? foot(p, before);
    const j = (i + 1) % n;
    const a = before[i]!,
      b = before[j]!,
      c = after[i]!,
      d = after[j]!;
    const origin = lerp(a, b, t),
      target = lerp(c, d, t);
    const v = minus(p, origin);
    if (t < 1e-7 || t > 1 - 1e-7) {
      const k = t < 0.5 ? i : j,
        prev = (k + n - 1) % n,
        next = (k + 1) % n;
      const left = unit(before[prev]!, before[k]!),
        right = unit(before[k]!, before[next]!);
      const u = unit(after[prev]!, after[k]!),
        w = unit(after[k]!, after[next]!);
      const det = cross(u, w);
      // Re-intersect both offset lines at a true mitre.
      if (Math.abs(cross(left, right)) > 0.15 && Math.abs(det) > 0.1) {
        const l = cross(left, v),
          r = cross(right, v);
        const offset = { x: (l * w.x - r * u.x) / det, y: (l * w.y - r * u.y) / det };
        if (Math.hypot(offset.x, offset.y) < 4 * Math.hypot(v.x, v.y))
          return { x: target.x + offset.x, y: target.y + offset.y };
      }
    }
    const u = unit(a, b),
      w = unit(c, d);
    const x = dot(v, u),
      y = cross(u, v);
    return { x: target.x + x * w.x - y * w.y, y: target.y + x * w.y + y * w.x };
  });
  // Some DXFs represent a single mitre as a cluster of sub-millimetre
  // stations. Its two sides can project onto different tangents. Carry
  // that tiny join as a unit so the stations never reverse their order.
  const count = cut.length;
  const start = cut.findIndex((p, i) => dist(p, cut[(i + count - 1) % count]!) >= 0.15);
  if (start < 0) return preserveOrder(cut, moved);
  for (let i = start; i < start + count; ) {
    let j = i + 1;
    while (
      j < start + count &&
      dist(cut[j % count]!, cut[(j - 1) % count]!) < 0.15 &&
      dist(cut[j % count]!, cut[i % count]!) < 0.6
    )
      j++;
    if (j - i > 1) {
      let dx = 0,
        dy = 0;
      for (let k = i; k < j; k++) {
        const d = minus(moved[k % count]!, cut[k % count]!);
        dx += d.x;
        dy += d.y;
      }
      for (let k = i; k < j; k++) {
        const p = cut[k % count]!;
        moved[k % count] = { x: p.x + dx / (j - i), y: p.y + dy / (j - i) };
      }
    }
    i = j;
  }
  return preserveOrder(cut, moved);
}

// At a change of nearest segment, two dense samples can acquire different
// tangential shifts. Restore their order along the original tangent without
// moving either sample in the normal direction. Leave genuine folds to the
// outline validator instead of attempting to untangle a broken pattern.
function preserveOrder(cut: readonly Point[], out: Point[]) {
  for (let pass = 0; pass < 16; pass++) {
    let adjusted = false;
    for (let i = 0; i < cut.length; i++) {
      const j = (i + 1) % cut.length;
      const length = dist(cut[i]!, cut[j]!);
      if (length < 1e-8 || length > 6) continue;
      const tangent = unit(cut[i]!, cut[j]!);
      const projection = dot(minus(out[j]!, out[i]!), tangent);
      if (projection >= 0.6 * length || projection < -5) continue;
      // The adaptive Pen sampler can leave wider gaps on a straight side.
      // Correct a short reversal only between two forward-facing flanks.
      if (length > 3 || projection < -2) {
        const prev = (i + cut.length - 1) % cut.length,
          next = (j + 1) % cut.length;
        if (
          projection > 0 ||
          dot(tangent, minus(out[i]!, out[prev]!)) <= 0.85 * dist(out[i]!, out[prev]!) ||
          dot(tangent, minus(out[next]!, out[j]!)) <= 0.85 * dist(out[next]!, out[j]!)
        )
          continue;
      }
      const delta = (0.7 * length - projection) / 2;
      for (const [k, d] of [
        [i, -delta],
        [j, delta],
      ] as const) {
        const p = out[k]!;
        out[k] = { x: p.x + d * tangent.x, y: p.y + d * tangent.y };
      }
      adjusted = true;
    }
    if (!adjusted) break;
  }
  return out;
}

export function anchorNotch(
  notch: CadTableNotch,
  cut: readonly Point[],
  sew: readonly Point[],
  map: (p: Point) => Point,
  mapStitch: (p: Point) => Point,
): CadTableNotch {
  const c = foot(notch.at, cut),
    s = foot(notch.at, sew);
  const [ring, fn, { seg, t }] =
    s.d < c.d ? ([sew, mapStitch, s] as const) : ([cut, map, c] as const);
  const a = ring[seg]!,
    b = ring[(seg + 1) % ring.length]!,
    x = fn(a),
    y = fn(b);
  const u = unit(a, b),
    w = unit(x, y);
  const rotate = (p: Point) => {
    const v = minus(p, lerp(a, b, t)),
      q = lerp(x, y, t);
    return {
      x: q.x + dot(v, u) * w.x - cross(u, v) * w.y,
      y: q.y + dot(v, u) * w.y + cross(u, v) * w.x,
    };
  };
  const anchor = notch.seamSourceAt;
  // A cut-only correction may rotate the glyph but not the paired
  // registration point stored on the stitch line.
  const source = anchor && foot(anchor, sew);
  let seamSourceAt = anchor && rotate(anchor);
  if (anchor && source && source.d < 1e-8) {
    seamSourceAt = lerp(
      mapStitch(sew[source.seg]!),
      mapStitch(sew[(source.seg + 1) % sew.length]!),
      source.t,
    );
  }
  return {
    ...notch,
    at: rotate(notch.at),
    seg: [rotate(notch.seg[0]), rotate(notch.seg[1])],
    seamSourceAt,
  };
}

export function motionPoints(stations: readonly Station[], move: ContourMove) {
  if (move.edgeLength && move.endVertexId) {
    const map = edgeLengthDisplacement(
      stations,
      move.vertexId,
      move.endVertexId,
      move.edgeLength,
      move.radius,
    );
    return stations.map((s) => map(s.pointMm));
  }
  if (!move.offsets) throw new Error('Choose a stitch point or edge.');
  const offsets = new Map(move.offsets.map((o) => [o.vertexId, o]));
  const result = stations.map(({ vertexId, pointMm: p }) => {
    const o = offsets.get(vertexId);
    offsets.delete(vertexId);
    return o ? { x: p.x + o.dx, y: p.y + o.dy } : p;
  });
  if (offsets.size) throw new Error('The edited contour has changed.');
  return result;
}

function vectors(ring: readonly Station[], pts: readonly Point[]) {
  return ring.flatMap(({ vertexId, pointMm: p }, i) =>
    dist(pts[i]!, p) < 1e-9 ? [] : [{ vertexId, dx: pts[i]!.x - p.x, dy: pts[i]!.y - p.y }],
  );
}

export function materialMotion(fixture: ShirtFixture, id: string, move: ContourMove): ContourMove {
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  if (!piece) throw new Error('The selected piece is no longer available.');
  const cut = piece.contours[0].vertices;
  const sew = stitchStations(fixture, piece);
  if (!sew) return move;
  const onStitch = sew.some((s) => s.vertexId === move.vertexId);
  const before = sew.map((s) => s.pointMm);
  const after = onStitch ? motionPoints(sew, move) : before;
  const outline = onStitch
    ? rebuildCut(
        cut.map((s) => s.pointMm),
        before,
        after,
      )
    : motionPoints(cut, move);
  const offsets = vectors(cut, outline);
  if (!offsets.length) offsets.push({ vertexId: cut[0]!.vertexId, dx: 0, dy: 0 });
  return {
    ...contourMove(offsets),
    ...(move.allowanceOnly && { allowanceOnly: true }),
    stitch: { offsets: vectors(sew, after) },
  };
}
