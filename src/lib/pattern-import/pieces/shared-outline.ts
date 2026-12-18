import type {
  BoxMm,
  PtMm,
  PieceEdit,
  PieceFamily,
  Seed,
  Sheet,
  SizeMap,
  SizeRun,
  SourceFileInfo,
} from '../types';
import { bboxOf, pointInPoly } from './geom';
import { sameReviewOutline } from './ink-contour/source-span';

function turn(a: PtMm, b: PtMm, c: PtMm) {
  const x = (b.x - a.x) * (c.y - a.y);
  const y = (b.y - a.y) * (c.x - a.x);
  return Math.abs(x - y) <= 8 * Number.EPSILON * (Math.abs(x) + Math.abs(y)) ? 0 : Math.sign(x - y);
}

/** Where a ring fails `simpleOuterRing`, by vertex index of the ring with the repeated close
 * dropped: an edge of no length, a turn straight back on itself (at the vertex it turns at), two
 * edges that touch or cross (`at`, `other`: their first vertices). */
export type RingDefect =
  | { kind: 'invalid'; at: number }
  | { kind: 'turns-back'; at: number }
  | { kind: 'crosses'; at: number; other: number };

/** The places a ring is not simple, up to `limit` of them (`simpleOuterRing` asks for one). */
export function ringDefects(points: PtMm[], limit = Infinity): RingDefect[] {
  const out: RingDefect[] = [];
  const first = points[0];
  if (!first || !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
    return [{ kind: 'invalid', at: 0 }];
  const last = points[points.length - 1];
  const ring =
    Math.hypot(first.x - last.x, first.y - last.y) <= 1e-9 ? points.slice(0, -1) : points;
  if (ring.length < 3) return [{ kind: 'invalid', at: 0 }];
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return {
      i,
      a,
      b,
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxY: Math.max(a.y, b.y),
    };
  });
  for (const { i, a, b } of edges) {
    if (a.x === b.x && a.y === b.y) out.push({ kind: 'invalid', at: i });
    else {
      const c = ring[(i + 2) % ring.length];
      if (turn(a, b, c) === 0 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0)
        out.push({ kind: 'turns-back', at: (i + 1) % ring.length });
    }
    if (out.length >= limit) return out;
  }
  if (out.length) return out;
  edges.sort((a, b) => a.minX - b.minX);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].minX <= e.maxX; j++) {
      const f = edges[j];
      const gap = Math.abs(e.i - f.i);
      if (gap === 1 || gap === ring.length - 1 || f.maxY < e.minY || f.minY > e.maxY) continue;
      if (
        turn(e.a, e.b, f.a) * turn(e.a, e.b, f.b) <= 0 &&
        turn(f.a, f.b, e.a) * turn(f.a, f.b, e.b) <= 0
      ) {
        out.push({ kind: 'crosses', at: Math.min(e.i, f.i), other: Math.max(e.i, f.i) });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

/** A PDF may repeat its first vertex at close, with sheet-transform roundoff.
 * Every other vertex and edge must belong to a single traversal of a simple ring. */
export function simpleOuterRing(points: PtMm[]): boolean {
  return ringDefects(points, 1).length === 0;
}

function corners(b: BoxMm) {
  return [b.minX, b.maxX].flatMap((x) => [b.minY, b.maxY].map((y) => ({ x, y })));
}

const standalone = /^all\s+sizes$/i;
const titleSuffix = /\(all\s+sizes\)\s*$/i;

/** Rebuild the offer from current source, candidate geometry and mapping when the drawing or its inputs change.
 * Only a fully visible, single-page perimeter can be inspected with this review. */
export function reviewSharedOutlines(
  families: PieceFamily[],
  sheet: Sheet,
  seeds: Seed[],
  run: SizeRun,
  map: SizeMap | null,
  files: SourceFileInfo[],
  expected: number | undefined,
  variant: string | null,
): PieceFamily[] {
  const labels = sheet.texts.filter(
    (t) => !t.background && (standalone.test(t.text.trim()) || titleSuffix.test(t.text)),
  );
  if (!labels.length || !map || expected !== run.sizes.length || expected < 2) return families;
  const sizes = run.sizes.flatMap((s) => {
    const e = map.entries.find((e) => e.source.rank === s.rank && e.source.label === s.label);
    return e?.card && !e.notDrawn
      ? [{ rank: s.rank, label: s.label, token: e.card.token, id: e.card.sizeId }]
      : [];
  });
  if (
    sizes.length !== expected ||
    new Set(sizes.map((s) => s.id)).size !== expected ||
    new Set(sizes.map((s) => s.token)).size !== expected
  )
    return families;

  return families.map((f) => {
    const seed = seeds.find((s) => s.id === f.seed);
    const title = seed?.text;
    if (!title || f.printedSizeRange || f.candidates.length !== expected) return f;
    const ring = f.candidates[0].outer;
    if (ring.length < 3 || !pointInPoly(title.anchor, ring)) return f;
    const local = labels.filter(
      (t) =>
        t.src.file === title.src.file &&
        t.src.page === title.src.page &&
        (standalone.test(t.text.trim()) || t.id === title.id) &&
        corners(t.bbox).every((p) => pointInPoly(p, ring)),
    );
    if (local.length !== 1) return f;
    const label = local[0];
    if (
      families.some(
        (other) => other !== f && other.candidates.some((c) => pointInPoly(label.anchor, c.outer)),
      )
    )
      return f;
    const file = files.find((v) => v.id === label.src.file && v.kind === 'pdf');
    if (!file?.sha256 || !sheet.poses.some((p) => p.page === label.src.page && p.file === file.id))
      return f;
    if (!simpleOuterRing(ring)) return f;
    if (
      !sizes.every((s) =>
        f.candidates.some(
          (c) =>
            c.rank === s.rank &&
            c.outcome === 'closed' &&
            c.guard?.status === 'held' &&
            c.guard.issues.every((i) => i.kind === 'own' || i.kind === 'corner_blind') &&
            !c.hole &&
            !c.adjacentGrade &&
            !c.operatorCorner &&
            !c.operatorSection &&
            c.outer.length === ring.length &&
            c.outer.every((p, i) => p.x === ring[i].x && p.y === ring[i].y) &&
            (!c.cornerBase || sameReviewOutline(c.cornerBase.points, ring)),
        ),
      )
    )
      return f;

    const box = bboxOf(ring);
    const paths = sheet.paths.filter((p) => {
      if (!p.closed || p.pts.length < 3 || p.background || p.src.file !== file.id) return false;
      const b = bboxOf(p.pts);
      return (
        Math.abs(b.minX - box.minX) <= 1 &&
        Math.abs(b.maxX - box.maxX) <= 1 &&
        Math.abs(b.minY - box.minY) <= 1 &&
        Math.abs(b.maxY - box.maxY) <= 1 &&
        sameReviewOutline(p.pts, ring)
      );
    });
    if (paths.length !== 1) return f;
    const path = paths[0];
    const style = sheet.styles[path.style];
    if (
      !simpleOuterRing(path.pts) ||
      path.src.page !== label.src.page ||
      path.visibleEdges !== true ||
      path.unknownPaint ||
      !style?.strokeRgb ||
      style.fill ||
      style.dash?.some((n) => n > 0)
    )
      return f;
    // A separate closed internal feature enclosing the inscription can own it instead.
    if (
      sheet.paths.some(
        (p) =>
          p !== path &&
          p.closed &&
          !p.background &&
          p.src.file === file.id &&
          pointInPoly(label.anchor, p.pts) &&
          p.pts.every((pt) => pointInPoly(pt, ring)),
      )
    )
      return f;
    const key = JSON.stringify([
      file.sha256,
      sheet.id,
      variant,
      title.src,
      title.text,
      label.src,
      label.text,
      label.bbox,
      path.src,
      path.pts,
      ring,
      sizes,
    ]);
    return {
      ...f,
      sharedOutline: {
        key,
        source: path.src,
        label,
        sizes,
        confirmed: false,
      },
    };
  });
}

/** Apply only the saved decision whose complete evidence still matches this offer. */
export function applySharedOutlineChoices(families: PieceFamily[], edits: PieceEdit[]) {
  return families.map((f) => {
    const offer = f.sharedOutline;
    if (!offer) return f;
    const confirmed = edits.some(
      (e) => e.kind === 'shared-outline' && e.seed === f.seed && e.key === offer.key,
    );
    return confirmed === offer.confirmed ? f : { ...f, sharedOutline: { ...offer, confirmed } };
  });
}
