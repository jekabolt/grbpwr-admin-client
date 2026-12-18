// Fold pieces (owner decision 8): a piece drawn as a half against a fold edge ("on fold", "im
// Stoffbruch", "сгиб", "au pli", AAMA layer 6 mirror line) is exported WHOLE — mirrored across the
// fold line — and the fold line is kept as an internal line (layer 8, written with ≥ 3 vertices by
// the writer, K1 obligation 14). The fold edge has no allowance: unfolding happens BEFORE any
// offset, so the derived cut/seam line simply runs across where the fold was.

import type { BoxMm, FoldFeature, PtMm } from '../types';
import { parseQuantity } from '../ai/evidence';
import { PIECE_NO_SRC } from '../pieces/seeds';
import {
  SegIndex,
  applyAffine,
  areaOf,
  bboxOf,
  ccw,
  closestOnPolyline,
  convexHull,
  dist,
  lineHits,
  reflection,
  sampleAlong,
  selfIntersects,
  signedArea,
} from './geom';

/** A vertex is ON the fold line within this distance, mm. */
export const FOLD_TOL_MM = 0.5;
/** The fold edge must be at least this long, mm. */
export const FOLD_MIN_MM = 10;

export type FoldLine = { a: PtMm; b: PtMm };

const unit = (f: FoldLine) => {
  const L = dist(f.a, f.b);
  return { x: (f.b.x - f.a.x) / L, y: (f.b.y - f.a.y) / L };
};
/** Signed distance of p from the fold line (left of a→b positive). */
export const sideOf = (f: FoldLine, p: PtMm) => {
  const u = unit(f);
  return u.x * (p.y - f.a.y) - u.y * (p.x - f.a.x);
};
/** Once unfolded, the two halves of a graded span meet at a fold endpoint.
 * Only their outside ends need drawn supports. Never bridge a gap to the fold. */
export function unfoldedGradeSpan(points: PtMm[], fold: FoldLine): PtMm[] | undefined {
  if (points.length < 2) return;
  const atEnd = (p: PtMm) => dist(p, fold.a) === 0 || dist(p, fold.b) === 0;
  const half = atEnd(points[0]) ? points.slice().reverse() : points;
  if (!atEnd(half[half.length - 1])) return;
  const side = sideOf(fold, half[0]);
  const arm = half.slice(0, -1);
  if (!arm.every((p) => sideOf(fold, p) * side > 0)) return;
  const mirror = reflection(fold.a, fold.b);
  return [...half, ...arm.reverse().map((p) => applyAffine(mirror, p))];
}

/** p projected onto the fold line. */
const onLine = (f: FoldLine, p: PtMm): PtMm => {
  const u = unit(f);
  const t = (p.x - f.a.x) * u.x + (p.y - f.a.y) * u.y;
  return { x: f.a.x + u.x * t, y: f.a.y + u.y * t };
};

export type Unfolded = {
  pts: PtMm[];
  /** The fold edge as it lay on the contour (its two end vertices), on the line exactly. */
  edge: [PtMm, PtMm];
  /**
   * A known fold edge (`span`): the farthest a vertex between its ends lay off the fold line, mm,
   * and where — what the unfold took into the piece (a nick, a wobble). Absent when nothing did.
   */
  straightened?: { mm: number; at: PtMm };
};

/**
 * The stretch of the outline along a KNOWN fold edge (the operator's pick, an edge the printed FOLD
 * points at): from the first to the last vertex on the line (≤ FOLD_TOL_MM) within the edge's
 * extent, as indices into `src` (ccw) going forward i0 → i1, and the vertex farthest off the line
 * between them. A fold is straight by definition: all of that lies inside the unfolded piece.
 * Null when fewer than two vertices lie on the line there.
 */
function spanAlong(
  src: readonly PtMm[],
  fold: FoldLine,
): { i0: number; i1: number; deepest: { mm: number; at: PtMm } | null } | null {
  const n = src.length;
  const L = dist(fold.a, fold.b);
  const on: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = along(fold, src[i]);
    if (Math.abs(sideOf(fold, src[i])) <= FOLD_TOL_MM && t >= -FOLD_TOL_MM && t <= L + FOLD_TOL_MM)
      on.push(i);
  }
  if (on.length < 2) return null;
  let lo = on[0];
  let hi = on[0];
  for (const i of on) {
    if (along(fold, src[i]) < along(fold, src[lo])) lo = i;
    if (along(fold, src[i]) > along(fold, src[hi])) hi = i;
  }
  if (lo === hi) return null;
  // of the two ways round from one end to the other, the fold stretch is the one nearer the line
  const way = (i0: number, i1: number) => {
    let worst = 0;
    let at: PtMm | null = null;
    for (let k = i0; k !== i1; k = (k + 1) % n) {
      const d = Math.abs(sideOf(fold, src[k]));
      if (d > worst) {
        worst = d;
        at = src[k];
      }
    }
    return { i0, i1, worst, at };
  };
  const w1 = way(lo, hi);
  const w2 = way(hi, lo);
  const w = w1.worst <= w2.worst ? w1 : w2;
  // the edge's ends are hull vertices; the straight run on the line may go on past them (a wobble
  // inside the tolerance): it is fold too, as the longest run takes it
  const onLine = (k: number) => Math.abs(sideOf(fold, src[k])) <= FOLD_TOL_MM;
  let i0 = w.i0;
  let i1 = w.i1;
  for (let k = 0; k < n && onLine((i0 - 1 + n) % n) && (i0 - 1 + n) % n !== i1; k++)
    i0 = (i0 - 1 + n) % n;
  for (let k = 0; k < n && onLine((i1 + 1) % n) && (i1 + 1) % n !== i0; k++) i1 = (i1 + 1) % n;
  return {
    i0,
    i1,
    deepest: w.worst > FOLD_TOL_MM && w.at ? { mm: w.worst, at: w.at } : null,
  };
}

/**
 * A known fold edge with a cut deeper than FOLD_LOOSE_TOL_MM between its ends (a slit, a notch cut
 * into the fold): how deep, where (mm along the edge from `fold.a`, and the point). Null when the
 * edge is straight within that.
 */
export function foldEdgeCut(
  pts: readonly PtMm[],
  fold: FoldLine,
): { depthMm: number; alongMm: number; at: PtMm } | null {
  const sp = spanAlong(ccw([...pts]), fold);
  const d = sp?.deepest;
  if (!d || d.mm <= FOLD_LOOSE_TOL_MM) return null;
  return { depthMm: d.mm, alongMm: along(fold, d.at), at: d.at };
}

/**
 * A hull edge may end at a short nick even though the same straight fold
 * continues on its far side. Extend on the selected axis only. A long
 * parallel return (a vent) or a deep cut must still stop the unfold.
 */
export function continuedFold(pts: readonly PtMm[], fold: FoldLine): FoldLine | null {
  const span = spanAlong(pts, fold);
  if (!span) return null;
  const n = pts.length;
  const extend = (start: number, step: number) => {
    let end = start;
    let gap = 0;
    for (let k = 1; k < n; k++) {
      const i = (start + step * k + n) % n;
      const d = Math.abs(sideOf(fold, pts[i]));
      if (d > FOLD_LOOSE_TOL_MM) break;
      if (d > FOLD_TOL_MM || gap > 0) {
        gap += dist(pts[i], pts[(i - step + n) % n]);
        if (gap > FOLD_MIN_MM) break;
      }
      if (d <= FOLD_TOL_MM) {
        end = i;
        gap = 0;
      }
    }
    return end;
  };
  const i = extend(span.i0, -1);
  const j = extend(span.i1, 1);
  if (i === span.i0 && j === span.i1) return null;
  const a = onLine(fold, pts[i]);
  const b = onLine(fold, pts[j]);
  if (dist(a, b) < dist(pts[span.i0], pts[span.i1]) + FOLD_EDGE_MIN_MM) return null;
  return along(fold, a) < along(fold, b) ? { a, b } : { a: b, b: a };
}

/**
 * Mirror a closed half outline across its fold edge into the whole outline. Null when the line is
 * not an edge of the outline (no run of ≥ 2 vertices on it ≥ 10 mm long) or the half straddles it.
 */
export function unfold(
  pts: readonly PtMm[],
  fold: FoldLine,
  /** On-line tolerance; above FOLD_TOL_MM the vertices within it are snapped onto the line (E4). */
  tol = FOLD_TOL_MM,
  /**
   * `fold` is a known edge of this outline (the operator's pick, the edge the printed FOLD points
   * at): the fold runs between its first and last vertex on the line within the edge's extent, and
   * whatever lies between them off the line (≤ FOLD_LOOSE_TOL_MM, a 1 mm nick) goes inside the
   * piece. Deeper is refused (`foldEdgeCut` says where). Without it the fold is the longest run of
   * vertices on the line, as before.
   */
  span = false,
): Unfolded | null {
  if (!(dist(fold.a, fold.b) > 0)) return null;
  let src = ccw([...pts]);
  const n = src.length;
  if (n < 3) return null;
  if (span) {
    const sp = spanAlong(src, fold);
    if (sp && !(sp.deepest && sp.deepest.mm > FOLD_LOOSE_TOL_MM)) {
      const sd = src.map((p) => sideOf(fold, p));
      // the half lies on one side: the far side within the span is folded in, outside it as before
      const inSpan = (i: number) =>
        sp.i0 <= sp.i1 ? i >= sp.i0 && i <= sp.i1 : i >= sp.i0 || i <= sp.i1;
      const rest = sd.filter((_, i) => !inSpan(i));
      const hi = Math.max(...rest);
      const lo = Math.min(...rest);
      if (!(hi > FOLD_TOL_MM && lo < -FOLD_TOL_MM)) {
        const Q: PtMm[] = [];
        for (let k = sp.i1; ; k = (k + 1) % n) {
          Q.push(src[k]);
          if (k === sp.i0) break;
        }
        if (Q.length >= 3) {
          Q[0] = onLine(fold, Q[0]);
          Q[Q.length - 1] = onLine(fold, Q[Q.length - 1]);
          if (dist(Q[0], Q[Q.length - 1]) >= FOLD_MIN_MM) {
            const M = reflection(fold.a, fold.b);
            const back: PtMm[] = [];
            for (let k = Q.length - 2; k >= 1; k--) back.push(applyAffine(M, Q[k]));
            return {
              pts: ccw([...Q, ...back]),
              edge: [Q[Q.length - 1], Q[0]],
              ...(sp.deepest ? { straightened: sp.deepest } : {}),
            };
          }
        }
      }
    }
    if (sp?.deepest && sp.deepest.mm > FOLD_LOOSE_TOL_MM) return null;
  }
  // a hand-drawn or scanned fold edge wanders by a millimetre or two (redcafe 44: a 2 mm notch
  // bump and a 0.3° drift); it becomes interior once unfolded, so it is straightened onto the line
  // Only the edge's own run is straightened: vertices within tol inside its span; at its ends only
  // what pokes past the line or lies within 1 mm of it, so a hem or neck vertex keeps its place.
  if (tol > FOLD_TOL_MM) {
    const L = dist(fold.a, fold.b);
    const mass = src.reduce((a, p) => a + sideOf(fold, p), 0);
    src = src.map((p) => {
      const sd = sideOf(fold, p);
      if (Math.abs(sd) > tol) return p;
      const t = along(fold, p);
      const outer = Math.sign(sd) !== Math.sign(mass) && Math.abs(sd) > FOLD_TOL_MM;
      const nearEnd = t > -5 && t < L + 5;
      return (t > 5 && t < L - 5) || (nearEnd && (outer || Math.abs(sd) <= 1))
        ? onLine(fold, p)
        : p;
    });
  }
  const s = src.map((p) => sideOf(fold, p));
  const hi = Math.max(...s);
  const lo = Math.min(...s);
  if (hi > FOLD_TOL_MM && lo < -FOLD_TOL_MM) return null; // straddles: not a fold edge
  const on = s.map((v) => Math.abs(v) <= FOLD_TOL_MM);
  if (on.every(Boolean)) return null;
  // longest circular run of on-line vertices (measured along the line)
  let best: { i0: number; i1: number; len: number } | null = null;
  const start = on.findIndex((v) => !v); // a vertex off the line: runs never wrap past it
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    let j = i;
    while (on[(j + 1) % n] && (j + 1) % n !== i) j = (j + 1) % n;
    const len = dist(src[i], src[j]);
    if (j !== i && (!best || len > best.len)) best = { i0: i, i1: j, len };
  }
  if (!best || best.len < FOLD_MIN_MM) return null;
  // Q = the non-fold path from the run's end around to its start (both ends snapped onto the line)
  const Q: PtMm[] = [];
  for (let k = best.i1; ; k = (k + 1) % n) {
    Q.push(src[k]);
    if (k === best.i0) break;
  }
  Q[0] = onLine(fold, Q[0]);
  Q[Q.length - 1] = onLine(fold, Q[Q.length - 1]);
  const M = reflection(fold.a, fold.b);
  const back: PtMm[] = [];
  for (let k = Q.length - 2; k >= 1; k--) back.push(applyAffine(M, Q[k]));
  const whole = ccw([...Q, ...back]);
  return { pts: whole, edge: [Q[Q.length - 1], Q[0]] };
}

/** Mirror image of points across the fold line, dropping those ON the line (they map to themselves). */
export function mirrorOff(points: readonly PtMm[], fold: FoldLine): PtMm[] {
  const M = reflection(fold.a, fold.b);
  return points
    .filter((p) => Math.abs(sideOf(fold, p)) > FOLD_TOL_MM)
    .map((p) => applyAffine(M, p));
}

/**
 * The fold line as written: the fold LINE clipped to the whole cut outline (G6: both ends on the
 * cut line ±0.3 mm). The span is the pair of hits that brackets the fold edge.
 */
export function foldLineOnCut(edge: [PtMm, PtMm], cut: readonly PtMm[]): [PtMm, PtMm] {
  const L = dist(edge[0], edge[1]);
  const u = { x: (edge[1].x - edge[0].x) / L, y: (edge[1].y - edge[0].y) / L };
  const hits = lineHits(edge[0], u, cut);
  const t0 = 0;
  const t1 = L;
  const before = hits.filter((t) => t <= t0 + 0.5);
  const after = hits.filter((t) => t >= t1 - 0.5);
  const ta = before.length ? before[before.length - 1] : t0;
  const tb = after.length ? after[0] : t1;
  const at = (t: number) => ({ x: edge[0].x + u.x * t, y: edge[0].y + u.y * t });
  return [at(ta), at(tb)];
}

/**
 * A fold edge for a piece whose TEXT says "on fold" but carries no fold line: the longest straight
 * run of the outline that is an edge of its convex hull (the half lies on one side of it) and at
 * least a quarter of the piece's long side. Null when there is none.
 */
export function straightFoldEdge(outline: readonly PtMm[]): FoldLine | null {
  const pts = ccw([...outline]);
  const n = pts.length;
  if (n < 3) return null;
  const hull = convexHull(pts);
  const span = Math.max(...hull.map((p) => Math.max(...hull.map((q) => dist(p, q)))));
  let best: { line: FoldLine; len: number } | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const len = dist(a, b);
    if (len < Math.max(FOLD_MIN_MM * 3, span * 0.25)) continue;
    const line = { a, b };
    // the outline must actually run along this hull edge (not just touch it at two corners)
    let along = 0;
    for (let k = 0; k < n; k++) {
      const p = pts[k];
      const q = pts[(k + 1) % n];
      if (Math.abs(sideOf(line, p)) <= FOLD_TOL_MM && Math.abs(sideOf(line, q)) <= FOLD_TOL_MM)
        along += dist(p, q);
    }
    if (along < len * 0.95) continue;
    if (!best || len > best.len) best = { line, len };
  }
  return best?.line ?? null;
}

/** The fold feature written for an unfolded size: line across the whole piece, cut to cut. */
export function foldFeature(
  ends: [PtMm, PtMm],
  base: Pick<FoldFeature, 'origin' | 'ranges' | 'confidence' | 'label'>,
): FoldFeature {
  return { kind: 'fold', a: ends[0], b: ends[1], ...base };
}

/** |area(whole) − 2·area(half)| / 2·area(half) — the unfold check of the probe. */
export const unfoldAreaError = (half: readonly PtMm[], whole: readonly PtMm[]) =>
  Math.abs(areaOf(whole) - 2 * areaOf(half)) / (2 * areaOf(half));

export { signedArea };

// ── fold evidence → edge → verified unfold (E1a, D3: what the drawing does not prove is asked) ──
//
// A fold WORD is evidence, never an edge. It unfolds a piece only when it is bound to a straight
// edge of THAT piece's own outline — the text near that edge, roughly parallel to it, and no other
// drawn line nearer to it (a word printed beside another piece's facing line belongs to that line)
// — and when the unfolded outline is a believable whole piece (`foldShapeProblem`). Anything less
// is a question for the operator: pick the edge, or "not a fold".

/** Shortest straight edge a fold may be, mm (a waistband's CB end is ~60 mm). */
export const FOLD_EDGE_MIN_MM = 30;
/** A fold word's centre lies within this of its edge (or 4 × its font size), mm. */
export const FOLD_TEXT_MAX_MM = 40;
/** …and its baseline within this of the edge's direction, degrees. */
export const FOLD_TEXT_ANGLE_DEG = 20;
/** The same fold edge in another size: parallel within this, degrees… */
export const FOLD_MATCH_ANGLE_DEG = 3;
/** …and its line within this of the reference edge's midpoint, mm. */
export const FOLD_MATCH_OFFSET_MM = 60;

export type FoldEdge = FoldLine & { lenMm: number };

const dirDeg = (f: FoldLine) => (Math.atan2(f.b.y - f.a.y, f.b.x - f.a.x) * 180) / Math.PI;
/** Smallest angle between two undirected directions, degrees (0…90). */
const lineAngle = (d1: number, d2: number) => {
  const x = (((d1 - d2) % 180) + 180) % 180;
  return Math.min(x, 180 - x);
};
/** Parameter of p's foot along f (0 at a, |ab| at b), mm. */
const along = (f: FoldLine, p: PtMm) => {
  const u = unit(f);
  return (p.x - f.a.x) * u.x + (p.y - f.a.y) * u.y;
};

/**
 * The straight edges a half can be unfolded across: edges of its convex hull (the half lies on one
 * side) that the outline itself runs along for ≥ 90 % of their length, at least `minMm` long.
 * Longest first.
 */
export function foldEdges(outline: readonly PtMm[], minMm = FOLD_EDGE_MIN_MM): FoldEdge[] {
  const pts = ccw([...outline]);
  const n = pts.length;
  if (n < 3) return [];
  const hull = convexHull(pts);
  const out: FoldEdge[] = [];
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const len = dist(a, b);
    if (len < minMm) continue;
    const line = { a, b };
    let run = 0;
    for (let k = 0; k < n; k++) {
      const p = pts[k];
      const q = pts[(k + 1) % n];
      if (Math.abs(sideOf(line, p)) <= FOLD_TOL_MM && Math.abs(sideOf(line, q)) <= FOLD_TOL_MM)
        run += dist(p, q);
    }
    if (run >= len * 0.9) out.push({ a, b, lenMm: len });
  }
  return out.sort((x, y) => y.lenMm - x.lenMm);
}

/**
 * The edge among `edges` that is `ref` in another size: parallel (≤ 3°), its line ≤ 60 mm from
 * ref's midpoint, overlapping ref along its direction; the nearest such. When the sizes are not
 * drawn in one frame (a file per size, redcafe 44…54) and the boxes are given, the fallback is the
 * parallel edge at the same place RELATIVE to its outline's box (≤ 15 % of the box away) and of a
 * similar length (0.6–1.6×). Null when none.
 */
export function matchFoldEdge(
  edges: readonly FoldEdge[],
  ref: FoldLine,
  refBox?: BoxMm | null,
  box?: BoxMm | null,
): FoldEdge | null {
  const mid = { x: (ref.a.x + ref.b.x) / 2, y: (ref.a.y + ref.b.y) / 2 };
  const rd = dirDeg(ref);
  let best: { e: FoldEdge; d: number } | null = null;
  for (const e of edges) {
    if (lineAngle(dirDeg(e), rd) > FOLD_MATCH_ANGLE_DEG) continue;
    const d = Math.abs(sideOf(e, mid));
    if (d > FOLD_MATCH_OFFSET_MM) continue;
    const t0 = along(e, ref.a);
    const t1 = along(e, ref.b);
    if (Math.max(t0, t1) < 0 || Math.min(t0, t1) > e.lenMm) continue;
    if (!best || d < best.d) best = { e, d };
  }
  if (best || !refBox || !box) return best?.e ?? null;
  const rel = (p: PtMm, b: BoxMm) => ({
    x: (p.x - b.minX) / Math.max(1e-6, b.maxX - b.minX),
    y: (p.y - b.minY) / Math.max(1e-6, b.maxY - b.minY),
  });
  const rm = rel(mid, refBox);
  const refLen = dist(ref.a, ref.b);
  for (const e of edges) {
    if (lineAngle(dirDeg(e), rd) > FOLD_MATCH_ANGLE_DEG) continue;
    const r = e.lenMm / refLen;
    if (r < 0.6 || r > 1.6) continue;
    const em = rel({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }, box);
    const d = Math.hypot(em.x - rm.x, em.y - rm.y);
    if (d <= 0.15 && (!best || d < best.d)) best = { e, d };
  }
  return best?.e ?? null;
}

/** Tolerance of the loose match: how far a drawn fold edge may wander off its line, mm. */
export const FOLD_LOOSE_TOL_MM = 3;

/**
 * The fold edge of another size when no clean straight edge matches `ref` (E4: redcafe 44 draws
 * its CB with a notch bump and a slight drift): the outline's supporting line on ref's side, its
 * direction refitted to the outline vertices within 3 mm of it, kept when that run spans ≥ 60 % of
 * ref's length. Unfold it with `unfold(…, FOLD_LOOSE_TOL_MM)` — the run is straightened onto the
 * line. Null when the outline has no such run.
 */
export function looseFoldEdge(
  outline: readonly PtMm[],
  ref: FoldLine,
  refBox: BoxMm,
  box: BoxMm,
): FoldEdge | null {
  const pts = ccw([...outline]);
  if (pts.length < 3) return null;
  let u = unit(ref);
  // ref's side of its own outline, relative to the box centre: the same side here
  const c0 = { x: (refBox.minX + refBox.maxX) / 2, y: (refBox.minY + refBox.maxY) / 2 };
  const rm = { x: (ref.a.x + ref.b.x) / 2, y: (ref.a.y + ref.b.y) / 2 };
  const nrm = (v: PtMm) => ({ x: -v.y, y: v.x });
  let n = nrm(u);
  const sign = Math.sign((rm.x - c0.x) * n.x + (rm.y - c0.y) * n.y) || 1;
  const runOf = (tol: number) => {
    const h = pts.map((p) => sign * (p.x * n.x + p.y * n.y));
    const top = Math.max(...h);
    return { run: pts.filter((_, i) => top - h[i] <= tol), top };
  };
  // pass 1 along ref's direction, generous; refit the direction to that run; pass 2 tight
  const first = runOf(FOLD_LOOSE_TOL_MM * 2).run;
  if (first.length >= 2) {
    const mx = first.reduce((a, p) => a + p.x, 0) / first.length;
    const my = first.reduce((a, p) => a + p.y, 0) / first.length;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (const p of first) {
      sxx += (p.x - mx) ** 2;
      sxy += (p.x - mx) * (p.y - my);
      syy += (p.y - my) ** 2;
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const v = { x: Math.cos(th), y: Math.sin(th) };
    if (lineAngle(dirDeg({ a: { x: 0, y: 0 }, b: v }), dirDeg(ref)) <= 5) {
      u = v.x * u.x + v.y * u.y >= 0 ? v : { x: -v.x, y: -v.y };
      n = nrm(u);
    }
  }
  const { run } = runOf(FOLD_LOOSE_TOL_MM);
  if (run.length < 2) return null;
  const t = run.map((p) => p.x * u.x + p.y * u.y);
  const t0 = Math.min(...t);
  const t1 = Math.max(...t);
  if (t1 - t0 < 0.6 * dist(ref.a, ref.b)) return null;
  // the line where most of the run lies (its median offset): a notch bump is an outlier, snapped in
  const offs = run.map((p) => p.x * n.x + p.y * n.y).sort((a, b) => a - b);
  const off = offs[Math.floor(offs.length / 2)];
  const at = (tt: number) => ({ x: u.x * tt + n.x * off, y: u.y * tt + n.y * off });
  void box;
  return { a: at(t0), b: at(t1), lenMm: t1 - t0 };
}

/** A fold word as printed: the text, its glyph-box centre, baseline direction and font size. */
export type FoldText = { text: string; at: PtMm; dirDeg: number; sizeMm: number };

/**
 * The edge a fold word labels, or null: its centre within max(40 mm, 4 × font) of the edge's line
 * and projecting onto the edge (±10 %), its baseline within 20° of the edge, and no OTHER drawn line
 * nearer to it — `nearerLine(p, d, edge)` says whether a line that is not this edge lies within d of
 * p. The nearest qualifying edge wins.
 */
export function bindFoldText(
  t: FoldText,
  edges: readonly FoldEdge[],
  nearerLine: (p: PtMm, d: number, edge: FoldEdge) => boolean,
): { edge: FoldEdge; d: number } | null {
  let best: { edge: FoldEdge; d: number } | null = null;
  const maxD = Math.max(FOLD_TEXT_MAX_MM, 4 * t.sizeMm);
  for (const e of edges) {
    const s = along(e, t.at);
    if (s < -0.1 * e.lenMm || s > 1.1 * e.lenMm) continue;
    const d = Math.abs(sideOf(e, t.at));
    if (d > maxD) continue;
    if (lineAngle(t.dirDeg, dirDeg(e)) > FOLD_TEXT_ANGLE_DEG) continue;
    if (nearerLine(t.at, d, e)) continue;
    if (!best || d < best.d) best = { edge: e, d };
  }
  return best;
}

/**
 * Unfold sanity: no bay deeper than this many times its width opens along the fold line (a plunging
 * V neck at 7° from the fold is the steepest real shape that still passes).
 */
export const FOLD_SLOT_DEPTH_RATIO = 4;
/** …counted only past this overhang beyond the fold line's ends, mm. */
export const FOLD_SLOT_MIN_MM = 30;
/** A whole piece larger than this either way is not believable, mm. */
export const FOLD_MAX_SIDE_MM = 2000;

/**
 * Why `whole` — a half mirrored across `axis` (the fold line, end to end on the outline) — is not a
 * believable whole piece, or null:
 *   • the outline crosses itself (and the half did not);
 *   • its area is not twice the half's (± 1 %), when the half is given;
 *   • it is not mirror-symmetric about the axis (± 1 mm);
 *   • a slot opens along the axis: outline running beyond the fold line's ends close to the axis
 *     (deeper than 4 × the slot's width) — a half unfolded across the wrong edge (palto 22: the
 *     back mirrored across its vent edge made a C with the vent cut out of its middle);
 *   • it is larger than 2 m either way.
 * Shared by semantics (before a size is written) and the gate (G6, on the written cut line).
 */
export function foldShapeProblem(
  whole: readonly PtMm[],
  axis: readonly [PtMm, PtMm],
  half?: readonly PtMm[] | null,
): string | null {
  return foldShapeIssue(whole, axis, half)?.detail ?? null;
}

/** Which `foldShapeProblem` signature failed (L13 tells an overlap or a slot from the rest). */
export type FoldShapeKind =
  | 'degenerate'
  | 'self-cross'
  | 'area'
  | 'size'
  | 'asymmetric'
  | 'slot'
  | 'run';

/** `foldShapeProblem` with the kind of the failure, or null. */
export function foldShapeIssue(
  whole: readonly PtMm[],
  axis: readonly [PtMm, PtMm],
  half?: readonly PtMm[] | null,
): { kind: FoldShapeKind; detail: string } | null {
  const f = { a: axis[0], b: axis[1] };
  const L = dist(f.a, f.b);
  if (!(L > 0)) return { kind: 'degenerate', detail: 'the fold line has no length' };
  // a half that already crosses itself is the fill's defect (the offset blocks it), not the fold's
  if (selfIntersects(whole) && !(half && selfIntersects(half)))
    return { kind: 'self-cross', detail: 'the unfolded outline crosses itself' };
  if (half && half.length >= 3) {
    const e = unfoldAreaError(half, whole);
    if (!(e <= 0.01))
      return {
        kind: 'area',
        detail: `the unfolded area is not twice the half (${(e * 100).toFixed(1)} % off)`,
      };
  }
  const b = bboxOf(whole);
  if (b.maxX - b.minX > FOLD_MAX_SIDE_MM || b.maxY - b.minY > FOLD_MAX_SIDE_MM)
    return {
      kind: 'size',
      detail: `the unfolded piece is ${(b.maxX - b.minX).toFixed(0)} × ${(b.maxY - b.minY).toFixed(0)} mm`,
    };
  const samples = sampleAlong(whole, true, 5);
  const M = reflection(f.a, f.b);
  const idx = new SegIndex([{ pts: whole, closed: true }], 10);
  let asym = 0;
  for (const p of samples) asym = Math.max(asym, idx.nearest(applyAffine(M, p), 50));
  if (asym > 1)
    return {
      kind: 'asymmetric',
      detail: `the unfolded outline is not symmetric about the fold (${asym === Infinity ? '> 50' : asym.toFixed(1)} mm)`,
    };
  // Past the fold line's ends the outline must turn away from the axis. Two signatures of a half
  // unfolded across the wrong edge: a narrow slot (deeper than 4 × its width), or a stretch running
  // PARALLEL to the axis (≤ 15°) close to it (< ½ the fold length) for > max(100 mm, 0.3 × fold) —
  // palto 22's CB above its vent, 128 mm off the vent edge it was unfolded across. A neckline
  // turning up at the end of a CF fold rises away from the axis, so it passes.
  let slot: { o: number; h: number } | null = null;
  let run = 0;
  let worstRun = 0;
  let prev: { s: number; h: number; side: number } | null = null;
  for (let i = 0; i <= samples.length; i++) {
    const p = samples[i % samples.length];
    const s = along(f, p);
    const o = s < 0 ? -s : s > L ? s - L : 0;
    const h = Math.abs(sideOf(f, p));
    const side = s < 0 ? -1 : s > L ? 1 : 0;
    if (
      o > FOLD_SLOT_MIN_MM &&
      o > FOLD_SLOT_DEPTH_RATIO * 2 * h &&
      (!slot || o / Math.max(h, 1e-6) > slot.o / Math.max(slot.h, 1e-6))
    )
      slot = { o, h };
    const cur = { s, h, side };
    if (prev && o > FOLD_SLOT_MIN_MM && side === prev.side && h < 0.5 * L) {
      const ds = Math.abs(s - prev.s);
      const dh = Math.abs(h - prev.h);
      if (ds > 0 && dh <= ds * Math.tan((15 * Math.PI) / 180)) run += Math.hypot(ds, dh);
      else run = 0;
    } else run = 0;
    worstRun = Math.max(worstRun, run);
    prev = cur;
  }
  if (slot)
    return {
      kind: 'slot',
      detail: `a ${2 * slot.h < 1 ? 'sub-millimetre' : (2 * slot.h).toFixed(0) + ' mm'} slot runs ${slot.o.toFixed(0)} mm along the fold line — not a fold edge`,
    };
  if (worstRun > Math.max(100, 0.3 * L))
    return {
      kind: 'run',
      detail: `the outline runs ${worstRun.toFixed(0)} mm along the fold line past its end — not a fold edge`,
    };
  return null;
}

/**
 * "Cut on fold" as a cutting-list phrase — never the bare verb ("9 Fold igen ærmerne sammen" is a
 * sewing step): on fold, mod fold, im (Stoff)bruch, со сгибом, по сгибу, au pli, na zgięciu, al
 * doblez, sulla piega, op de vouw, centre back fold.
 */
const CUT_ON_FOLD =
  /on\s+(?:the\s+)?fold|mod\s+fold|im\s*(?:stoff)?bruch|stoffbruch|со\s+сгибом|по\s+сгибу|au\s+pli|na\s+zgi[eę]ciu|al\s+doblez|sulla\s+piega|op\s+de\s+vouw|(?:centre|center|cb)\s+(?:back\s+)?fold/iu;
/** A numbered cutting-list line: "26 Обтачка горловины спинки со сгибом 1х", "67. Forstykke, 1 gang mod fold". */
// R5: a list line may lead with a bullet (• · * - –), a piece word (Piece / Pc. / Teil / Деталь /
// Det. / № / No. / Nr.) and a parenthesised number: "• 123 BACK cut on fold", "Piece 123 BACK …",
// "(12) Spinka со сгибом".
const LIST_HEAD = String.raw`^\s*(?:[•·*\-–]\s*)?(?:(?:piece|pc\.?|teil|деталь|дет\.?|det\.?|№|no\.?|nr\.?)\s*)?\(?(${PIECE_NO_SRC})\)?\s*[.\-–:)]?`;
const LIST_LINE = new RegExp(String.raw`${LIST_HEAD}\s+\S`, 'iu');
/**
 * A text item that is only a list number WITH list punctuation ("67.", "4 -", "(12)"): the PDF split
 * it off its line. A bare "0" or "7" (a ruler, a tile) is not joined.
 */
const LIST_NO_ONLY = new RegExp(
  String.raw`^\s*(?:[•·*\-–]\s*)?(?:(?:piece|pc\.?|teil|деталь|дет\.?|det\.?|№|no\.?|nr\.?)\s*)?(?:\((${PIECE_NO_SRC})\)|(${PIECE_NO_SRC})\s*[.\-–:)])\s*$`,
  'iu',
);

/** A text line as the cutting list compares it (whitespace collapsed). */
export const normFoldLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** One "cut on fold" line of the cutting list. */
export type FoldListEntry = {
  /** As printed ("1 - Спинка со сгибом 1 дет."). */
  text: string;
  /** Its piece number ("1", "9", "2a"). */
  no: string;
  /** The piece's name words, lower case, without the number, the fold phrase and the count. */
  words: string[];
  /**
   * R5 backstop: a "cut on fold" line the list grammar does not read ("1234 BACK …", "Back: cut on
   * fold") and that no piece consumed as its own fold evidence. Never bound, never dropped — an
   * unbound file-level entry.
   */
  unparsed?: boolean;
};

const LIST_NOISE =
  /on\s+(?:the\s+)?fold|mod\s+fold|im\s*(?:stoff)?bruch|stoffbruch|со\s+сгибом|по\s+сгибу|au\s+pli|na\s+zgi[eę]ciu|al\s+doblez|sulla\s+piega|op\s+de\s+vouw|\bcut\b|\bgang\b|\bdet\b|дет|\d+\s*[xх×]|[xх×]\s*\d+|\d+/giu;

/**
 * The cutting list's fold pieces, from the document's text (instruction pages): numbered lines that
 * say "cut on fold", one per number. The sheet may draw these pieces with curves only (r4454), so
 * each entry is bound to a piece only by its printed number or name (`bindFoldListEntry`).
 */
export function foldListEntries(
  texts: readonly string[],
  /** Lines a piece already took as its fold evidence (edge, internal line or label) — normalised. */
  consumed: ReadonlySet<string> = new Set(),
): FoldListEntry[] {
  const byNo = new Map<string, FoldListEntry>();
  const unparsed = new Map<string, FoldListEntry>();
  for (let i = 0; i < texts.length; i++) {
    let t = normFoldLine(texts[i]);
    if (!CUT_ON_FOLD.test(t)) continue;
    // "67." + "Forstykke, 1 gang mod fold": a number item right before the line is its number
    const prev = i > 0 ? normFoldLine(texts[i - 1]) : '';
    if (!LIST_LINE.test(t) && prev && LIST_NO_ONLY.test(prev)) t = `${prev} ${t}`;
    const m = LIST_LINE.exec(t);
    if (!m) {
      if (!consumed.has(t) && !unparsed.has(t))
        unparsed.set(t, { text: t, no: '', words: [], unparsed: true });
      continue;
    }
    const no = m[1].toLowerCase();
    if (byNo.has(no)) continue;
    const words = t
      .slice(m[0].length - 1)
      .replace(LIST_NOISE, ' ')
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((w) => w.length >= 3);
    byNo.set(no, { text: t, no, words });
  }
  return [...byNo.values(), ...unparsed.values()];
}

const normLabel = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.,:;()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The piece a cutting-list entry names (S5: entries are bound, never counted): a piece whose label
 * (its seed's text, or a title label inside it) IS the entry's number ("1", "9." for 9), else the
 * one piece whose title holds every name word of the entry. Null when no piece, or more than one,
 * fits — the entry then stays a file-level question.
 */
export function bindFoldListEntry<S>(
  e: FoldListEntry,
  pieces: readonly { seed: S; labels: readonly string[] }[],
): S | null {
  if (e.unparsed || !e.no) return null;
  const byNo = pieces.filter((p) => p.labels.some((l) => normLabel(l) === e.no));
  if (byNo.length === 1) return byNo[0].seed;
  if (byNo.length > 1 || !e.words.length) return null;
  const byName = pieces.filter((p) =>
    p.labels.some((l) => {
      const ws = normLabel(l).split(/[^\p{L}]+/u);
      return e.words.every((w) =>
        ws.some((x) => x.startsWith(w) || (w.startsWith(x) && x.length >= 4)),
      );
    }),
  );
  return byName.length === 1 ? byName[0].seed : null;
}

/**
 * N3: one numbered cutting-list line that prints a count ("69. Ærme, 4 gange", "7 - Карман - 2
 * дет."). The count is the line's own statement about ITS piece; it is bound by the printed number
 * (`bindListEntry`) before it says anything about a piece on the sheet.
 */
export type QtyListEntry = {
  text: string;
  no: string;
  words: string[];
  qty: number;
  /**
   * It sits in a cutting-list section: the run of list lines right under an explicit cutting
   * header («Klippevejledning», «Раскрой деталей…», «Cutting layout»; ended by the next header),
   * and names no fabric of its own. Only such a line may answer a count by itself; any other numbered line with
   * a count ("69. Pres sømmen 4 gange", a sewing step) is a pre-filled question at most.
   */
  section: boolean;
  /** Lists (scopes) that print another count for this number — no count is taken from them. */
  conflict?: string[];
  /**
   * Codex N3: every word after the number that is NOT cut vocabulary (cut / klip / zuschneiden /
   * кроить, × / gange / mal / раз, pair / Paar / пар, on fold…), any length — «Sy ærme» keeps «sy».
   * The count answers by itself only when these are all the piece's own title or code.
   */
  rest: string[];
};

/** Cut vocabulary: the words a cutting-list line may hold beside the piece's name. */
const CUT_VOCAB = new Set(
  (
    'cut cutting klip klippes klippe klippet tilskjær zuschneiden zuschnitt schneiden кроить кроят ' +
    'выкроить раскроить coupez couper couper taglia tagliare cortar corte knip wytnij x х gang gange ' +
    'ganger gånger ggr mal раз fois volte veces keer razy times pair pairs paar paarig пар пара пары ' +
    'дет деталь детали деталей шт mod mot fold on the im bruch stoffbruch со сгибом по сгибу au pli ' +
    'na zgięciu al doblez sulla piega op de vouw'
  ).split(' '),
);

/** The words of a list line's rest (after its number) that are not cut vocabulary. */
function restWords(rest: string): string[] {
  return rest
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w && !CUT_VOCAB.has(w));
}

/** A list line names its piece in a few words; a longer line is an instruction step. */
const QTY_LIST_MAX_WORDS = 4;
/** A cutting-list header: a short line naming the cutting (DA/NO/SE/DE/EN/RU/PL/FR/ES/NL/IT). */
const CUT_HEADER =
  /klipp|tilskj[æa]r|tillsk[äa]r|zuschn|zuschneid|\bcut(?:ting)?\b|раскро|кроить|(?<!\p{L})крой|wykr[oó]j|kroj|\bcoupe|\bcorte\b|\bknip|taglio/iu;
/** A header counts for the list run starting this many text items after it. */
const CUT_HEADER_REACH = 8;
/** A list line naming a fabric of its own ("2 x lining") counts per fabric: never one count. */
const FABRIC_WORD =
  /lining|interfacing|fusing|futter|einlage|vlies|подклад|дублерин|флизелин|podszewk|flizelin|doublure|entoilage|forro|entretela|vlieseline|mellemlæg|indlæg|innlegg|mellanlägg|foer/iu;

/**
 * The cutting list's counts, from the document's text: numbered lines whose remainder (after the
 * number) prints a count. Each cutting header opens a scope (main fabric, lining, interfacing —
 * r4454 numbers its interfacing list 1..4 again): copies of a number inside one scope that disagree
 * prove nothing (dropped); scopes that disagree are kept apart and the entry carries the others as
 * `conflict` (asked, never applied).
 */
export function quantityListEntries(texts: readonly string[]): QtyListEntry[] {
  type Raw = {
    at: number;
    scope: number;
    text: string;
    no: string;
    words: string[];
    rest: string[];
    qty: number;
  };
  const raws: Raw[] = [];
  let scope = 0;
  const headerAt: number[] = [];
  const cutHeader = new Set<number>();
  for (let i = 0; i < texts.length; i++) {
    let t = normFoldLine(texts[i]);
    // Codex: a section title at the START of a line («Syning: 69. Pres sømmen 4 gange») ends the
    // cutting section as hard as one on its own line; nothing on that line counts
    const lead = /^(\p{L}[\p{L}\s/-]{0,40}):\s*\S/u.exec(t);
    if (lead && lead[1].trim().split(/\s+/).length <= 3) {
      scope++;
      headerAt.push(i);
      if (CUT_HEADER.test(lead[1])) cutHeader.add(i);
      continue;
    }
    // "69." + "Ærme, 4 gange": a number item right before the line is its number
    const prev = i > 0 ? normFoldLine(texts[i - 1]) : '';
    if (!LIST_LINE.test(t) && prev && LIST_NO_ONLY.test(prev)) t = `${prev} ${t}`;
    const m = LIST_LINE.exec(t);
    if (!m) {
      const short = t.split(/\s+/).length;
      // a header is a title, not a sentence («Alle dele klippes med 1 cm sømrum.» is none)
      if (CUT_HEADER.test(t) && short <= 6 && !/[.!?]\s*$/.test(t)) {
        scope++;
        headerAt.push(i);
        cutHeader.add(i);
      } else if (/:\s*$/.test(t) && short <= 4 && !(cutHeader.has(i - 1) && /^\p{Ll}/u.test(t))) {
        // another section's title («Syning:», «Strygeindlæg:») ends the cutting section; a short
        // lower-case «ткани:» right under a cutting header is that header's own second line
        scope++;
        headerAt.push(i);
      }
      continue;
    }
    const rest = t.slice(m[0].length - 1);
    const qty = parseQuantity(rest);
    if (qty == null) continue;
    const words = rest
      .replace(LIST_NOISE, ' ')
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter(
        (w) =>
          w.length >= 3 && !/^(?:gange?r?|gånger|ggr|mal|fois|razy|keer|veces|дет|шт)$/u.test(w),
      );
    if (!words.length || words.length > QTY_LIST_MAX_WORDS) continue;
    raws.push({ at: i, scope, text: t, no: m[1].toLowerCase(), words, rest: restWords(rest), qty });
  }
  // runs: list lines one after another (a split-off number item between them)
  const inSection = new Set<Raw>();
  for (let k = 0; k < raws.length; ) {
    let e = k;
    // a header between two list lines ends the run hard (Codex: «…4 gange» / «Syning:» / «69. …»)
    while (
      e + 1 < raws.length &&
      raws[e + 1].at - raws[e].at <= 2 &&
      !headerAt.some((h) => h > raws[e].at && h < raws[e + 1].at)
    )
      e++;
    const run = raws.slice(k, e + 1);
    // Codex: only an explicit cutting header opens a section (a run of numbered steps with counts
    // does not); the section is the list run right under it and ends at the next header
    const last = headerAt.filter((h) => h < run[0].at).pop();
    const head = last != null && cutHeader.has(last) && run[0].at - last <= CUT_HEADER_REACH;
    if (head) for (const r of run) inSection.add(r);
    k = e + 1;
  }
  // per number: one entry per scope (a scope whose copies disagree is dropped)
  const byNo = new Map<string, Map<number, Raw | null>>();
  for (const r of raws) {
    const sc = byNo.get(r.no) ?? new Map<number, Raw | null>();
    byNo.set(r.no, sc);
    const was = sc.get(r.scope);
    if (was === undefined) sc.set(r.scope, r);
    else if (was && was.qty !== r.qty) sc.set(r.scope, null);
  }
  const out: QtyListEntry[] = [];
  for (const [no, sc] of byNo) {
    const live = [...sc.values()].filter((r): r is Raw => !!r);
    if (!live.length) continue;
    const first = live.find((r) => inSection.has(r)) ?? live[0];
    const others = live.filter((r) => r.qty !== first.qty);
    out.push({
      text: first.text,
      no,
      words: first.words,
      rest: first.rest,
      qty: first.qty,
      section: inSection.has(first) && !FABRIC_WORD.test(first.text),
      ...(others.length ? { conflict: others.map((r) => r.text) } : {}),
    });
  }
  return out;
}

/**
 * The piece a list entry names and HOW: 'no' = the only piece labelled with the entry's printed
 * number (the number is printed twice — on the piece and in the list), 'name' = the only piece whose
 * title holds every name word (a weaker link: shown as the answer, still asked).
 */
export function bindListEntry<S>(
  e: { no: string; words: readonly string[] },
  pieces: readonly { seed: S; labels: readonly string[] }[],
): { seed: S; by: 'no' | 'name' } | null {
  const byNo = pieces.filter((p) => p.labels.some((l) => normLabel(l) === e.no));
  if (byNo.length === 1) return { seed: byNo[0].seed, by: 'no' };
  if (byNo.length > 1 || !e.words.length) return null;
  const s = bindFoldListEntry({ text: '', no: e.no, words: [...e.words] }, pieces);
  return s == null ? null : { seed: s, by: 'name' };
}

/** The drawn lines around a piece that are not its own outline (any size): see `foldWordRole`. */
export type OtherLines = {
  /** Is a line other than `edge` within d of p? */
  nearer: (p: PtMm, d: number, edge: FoldEdge) => boolean;
  /** The nearest such line within maxD of p, with its direction at the nearest point. */
  nearest: (
    p: PtMm,
    maxD: number,
  ) => { pts: PtMm[]; closed: boolean; d: number; dirDeg: number } | null;
  /** L13: every such line passing within r of p (a fold bracket and its ticks). */
  within?: (p: PtMm, r: number) => { pts: PtMm[]; closed: boolean }[];
};

/**
 * What a fold word in or beside a piece says about it:
 *   • 'edge'     — it labels a straight edge of the outline (`bindFoldText`), or the line it labels
 *                  runs along such an edge (a fold bracket / symbol line): a cut-on-fold claim;
 *   • 'internal' — it labels a line that crosses the piece from outline to outline (a welt's or a
 *                  facing's fold-back line, zhaket 10 "Umbruch"): kept as an internal line, no claim;
 *   • 'label'    — it labels no line ("Спинка со сгибом" beside the grain arrow): a claim with no
 *                  edge — the operator is asked.
 */
export function foldWordRole(
  t: FoldText,
  edges: readonly FoldEdge[],
  outer: readonly PtMm[],
  lines: OtherLines,
):
  | { kind: 'edge'; edge: FoldEdge; d: number; how: 'text' | 'symbol' }
  | { kind: 'internal' }
  | { kind: 'label' } {
  const b = bindFoldText(t, edges, lines.nearer);
  if (b) return { kind: 'edge', edge: b.edge, d: b.d, how: 'text' };
  const maxD = Math.max(FOLD_TEXT_MAX_MM, 4 * t.sizeMm);
  const L = lines.nearest(t.at, maxD);
  if (!L || lineAngle(L.dirDeg, t.dirDeg) > FOLD_TEXT_ANGLE_DEG) return { kind: 'label' };
  if (!L.closed && L.pts.length >= 2) {
    const e0 = closestOnPolyline(L.pts[0], outer, true).d;
    const e1 = closestOnPolyline(L.pts[L.pts.length - 1], outer, true).d;
    if (e0 <= 3 && e1 <= 3) return { kind: 'internal' };
  }
  const chord = { a: L.pts[0], b: L.pts[L.pts.length - 1] };
  if (dist(chord.a, chord.b) > 0)
    for (const e of edges) {
      if (lineAngle(dirDeg(chord), dirDeg(e)) > 10) continue;
      const fits = L.pts.every((q) => {
        const s = along(e, q);
        return Math.abs(sideOf(e, q)) <= maxD && s >= -0.1 * e.lenMm && s <= 1.1 * e.lenMm;
      });
      if (fits) return { kind: 'edge', edge: e, d: Math.abs(sideOf(e, t.at)), how: 'symbol' };
    }
  return { kind: 'label' };
}

// ── L13 half on fold (owner decision 19.10 a) ───────────────────────────────────────────────────
//
// A piece printed «cut on fold» whose half cannot be unfolded into a believable whole — mirrored,
// the half overlaps itself (ulmus LOWER SKIRT RUFFLE XS/S: the tapered tips cross the fold line) or
// leaves a slot along the fold (M/L/XL) — is exported as the HALF, as drawn, its fold edge written
// as the AAMA mirror line (layer 6, «CUT ON FOLD»): the cutter folds the fabric (the owner's SK_2).
// The edge is the one the sheet points at: a fold bracket (a line with end ticks turned the same
// way) beside a «cut on fold» text, or that text itself (`bindFoldText`), aiming at exactly one
// straight run of each size's outline. No convex-hull filter here: the ruffle's XS end is no hull
// edge (its tips cross the line).

/** «cut on fold» as printed — the cutting-list phrase (`CUT_ON_FOLD`), never the bare verb. */
export const saysCutOnFold = (t: string) => CUT_ON_FOLD.test(t);

/** A bracket tick leaves the body by at least this, mm… */
export const BRACKET_TICK_MIN_MM = 2;
/** …is at most this long (a leg drawn down to the edge included), mm… */
export const BRACKET_TICK_MAX_MM = 150;
/** …and turns from the body by at least this, degrees. */
export const BRACKET_TICK_MIN_DEG = 45;
/** The edge a bracket aims at lies within this of its body, on its ticks' side, mm. */
export const BRACKET_REACH_MM = 150;

/**
 * The straight runs of a closed outline: maximal stretches of consecutive vertices within
 * FOLD_TOL_MM of their chord, at least `minMm` long, a→b in ccw order. Longest first. Unlike
 * `foldEdges` the outline may lie on both sides of the run's line.
 */
export function straightRuns(outline: readonly PtMm[], minMm = FOLD_EDGE_MIN_MM): FoldEdge[] {
  const pts = ccw([...outline]);
  const n = pts.length;
  if (n < 3) return [];
  // start at the sharpest turn: no run wraps past the start
  let s0 = 0;
  let worst = -1;
  for (let i = 0; i < n; i++) {
    const p = pts[(i - 1 + n) % n];
    const q = pts[i];
    const r = pts[(i + 1) % n];
    let t = Math.abs(Math.atan2(r.y - q.y, r.x - q.x) - Math.atan2(q.y - p.y, q.x - p.x));
    if (t > Math.PI) t = 2 * Math.PI - t;
    if (t > worst) {
      worst = t;
      s0 = i;
    }
  }
  const at = (k: number) => pts[(s0 + k) % n];
  return openRuns(
    Array.from({ length: n + 1 }, (_, k) => at(k)),
    minMm,
  )
    .map((r) => r.edge)
    .sort((x, y) => y.lenMm - x.lenMm);
}

/** Straight runs of an open polyline (indices into it), at least `minMm` long. */
function openRuns(P: readonly PtMm[], minMm: number): { edge: FoldEdge; i: number; j: number }[] {
  const out: { edge: FoldEdge; i: number; j: number }[] = [];
  let i = 0;
  while (i < P.length - 1) {
    let j = i + 1;
    while (j + 1 < P.length) {
      const line = { a: P[i], b: P[j + 1] };
      if (!(dist(line.a, line.b) > 0)) break;
      let ok = true;
      for (let k = i + 1; k <= j && ok; k++) ok = Math.abs(sideOf(line, P[k])) <= FOLD_TOL_MM;
      if (!ok) break;
      j++;
    }
    const len = dist(P[i], P[j]);
    if (len >= minMm) out.push({ edge: { a: P[i], b: P[j], lenMm: len }, i, j });
    i = j;
  }
  return out;
}

/** A fold bracket read beside a «cut on fold» text: its body a→b and the side its ticks turn to. */
export type FoldBracket = {
  a: PtMm;
  b: PtMm;
  /** +1: the ticks turn to the left of a→b; −1: to the right. */
  side: 1 | -1;
  /** The text it was read beside, as printed. */
  text: string;
  /** Text centre → body line, mm. */
  d: number;
};

/**
 * The fold bracket a «cut on fold» text labels, or null: a straight run (≥ 30 mm) of another drawn
 * line, parallel to the text (≤ 20°), within max(40 mm, 4 × font) of its centre and under it
 * (±10 %), whose BOTH ends carry a tick — a stroke from that end (the same polyline going on, or
 * another line starting there, ≤ 1 mm), ≥ 45° to the body, ≥ 2 mm off it — turned to the same side.
 * The nearest such body wins. Arrowheads at a leg's far end are not needed.
 */
export function foldBracket(
  t: FoldText,
  lines: OtherLines,
  cutOnFoldConfirmed = false,
): FoldBracket | null {
  const labelledSymbol = cutOnFoldConfirmed && /^fold$/i.test(t.text.trim());
  if (!lines.within || !(labelledSymbol || saysCutOnFold(t.text))) return null;
  const within = lines.within;
  const maxD = Math.max(FOLD_TEXT_MAX_MM, 4 * t.sizeMm);
  // a body passes within maxD of the text (it lies under it); its ticks are looked up at its ends
  const near = within(t.at, maxD);
  /** The far ends of the strokes leaving E (other than along the body). */
  const strokes = (E: PtMm, own: readonly PtMm[], k: number, dir: 1 | -1): PtMm[] => {
    const out: PtMm[] = [];
    // a stroke's first few vertices (a densified tick, a leg ending in an arrowhead)
    const walk = (P: readonly PtMm[], from: number, step: 1 | -1) => {
      for (let m = from, c = 0; m >= 0 && m < P.length && c < 4; m += step, c++) {
        if (dist(E, P[m]) > BRACKET_TICK_MAX_MM) break;
        out.push(P[m]);
      }
    };
    walk(own, k + dir, dir);
    for (const L of within(E, 1)) {
      if (L.pts === own || L.closed || L.pts.length < 2) continue;
      const P = L.pts;
      if (dist(P[0], E) <= 1) walk(P, 1, 1);
      if (dist(P[P.length - 1], E) <= 1) walk(P, P.length - 2, -1);
    }
    return out;
  };
  const tickSide = (E: PtMm, body: FoldLine, far: readonly PtMm[]): 1 | -1 | 0 => {
    let side: 1 | -1 | 0 = 0;
    for (const q of far) {
      const len = dist(E, q);
      if (len < BRACKET_TICK_MIN_MM || len > BRACKET_TICK_MAX_MM) continue;
      if (lineAngle(dirDeg({ a: E, b: q }), dirDeg(body)) < BRACKET_TICK_MIN_DEG) continue;
      const h = sideOf(body, q);
      if (Math.abs(h) < BRACKET_TICK_MIN_MM) continue;
      const sg: 1 | -1 = h > 0 ? 1 : -1;
      if (side && side !== sg) return 0; // ticks both ways at one end: no bracket
      side = sg;
    }
    return side;
  };
  let best: FoldBracket | null = null;
  for (const L of near) {
    if (L.closed || L.pts.length < 2) continue;
    for (const r of openRuns(L.pts, FOLD_EDGE_MIN_MM)) {
      const body = { a: r.edge.a, b: r.edge.b };
      const len = r.edge.lenMm;
      if (lineAngle(dirDeg(body), t.dirDeg) > FOLD_TEXT_ANGLE_DEG) continue;
      const s = along(body, t.at);
      if (s < -0.1 * len || s > 1.1 * len) continue;
      const d = Math.abs(sideOf(body, t.at));
      if (d > maxD || (best && d >= best.d)) continue;
      const sa = tickSide(body.a, body, strokes(body.a, L.pts, r.i, -1));
      const sb = tickSide(body.b, body, strokes(body.b, L.pts, r.j, 1));
      if (!sa || sa !== sb) continue;
      best = { a: body.a, b: body.b, side: sa, text: t.text, d };
    }
  }
  return best;
}

/**
 * The straight runs of `outer` a bracket aims at: parallel to its body (≤ 3°), on its ticks' side
 * within BRACKET_REACH_MM, under ≥ 90 % of the body, the body at least half the run's length, and
 * the first outline hit of rays cast from the body (5 / 50 / 95 %) toward the ticks' side.
 */
export function bracketEdges(
  br: FoldBracket,
  outer: readonly PtMm[],
  runs: readonly FoldEdge[],
): FoldEdge[] {
  const body = { a: br.a, b: br.b };
  const L = dist(br.a, br.b);
  if (!(L > 0)) return [];
  const u = unit(body);
  const n = { x: -u.y * br.side, y: u.x * br.side };
  const out: FoldEdge[] = [];
  for (const e of runs) {
    if (lineAngle(dirDeg(e), dirDeg(body)) > FOLD_MATCH_ANGLE_DEG) continue;
    if (L < 0.5 * e.lenMm) continue;
    const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    const off = sideOf(body, mid) * br.side;
    if (off <= 0 || off > BRACKET_REACH_MM) continue;
    const t0 = along(body, e.a);
    const t1 = along(body, e.b);
    if (Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) < 0.9 * L) continue;
    const hitsRun = (f: number) => {
      const o = { x: br.a.x + (br.b.x - br.a.x) * f, y: br.a.y + (br.b.y - br.a.y) * f };
      const ts = lineHits(o, n, outer).filter((x) => x > 1e-6);
      if (!ts.length) return false;
      const q = { x: o.x + n.x * ts[0], y: o.y + n.y * ts[0] };
      const s = along(e, q);
      return Math.abs(sideOf(e, q)) <= 1 && s >= -1 && s <= e.lenMm + 1;
    };
    if ([0.05, 0.5, 0.95].every(hitsRun)) out.push(e);
  }
  return out;
}

/**
 * Why the half cannot be unfolded across `edge` (one of its straight runs), in L13's terms:
 *   overlap — mirrored, the half overlaps itself: it crosses the fold line away from the edge (the
 *             ruffle's tips), or the unfolded outline crosses itself;
 *   slot    — the unfold opens a narrow slot along the fold line (foldShapeIssue 'slot');
 *   unfolds — the unfold is a believable whole (no half: the ordinary unfold applies);
 *   other   — anything else (the edge is not where the outline runs, the area or the symmetry
 *             fails, the outline crosses the edge itself, a wide run along the fold line past its
 *             end — the wrong-edge signature): never a half on its own.
 */
export function halfFoldReason(
  outer: readonly PtMm[],
  edge: FoldEdge,
):
  | { kind: 'overlap' | 'slot'; detail: string }
  | { kind: 'unfolds' }
  | { kind: 'other'; detail: string } {
  const pts = ccw([...outer]);
  const f = { a: edge.a, b: edge.b };
  const L = dist(f.a, f.b);
  if (pts.length < 3 || !(L > 0)) return { kind: 'other', detail: 'no outline' };
  let mass = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    mass += sideOf(f, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }) * dist(p, q);
  }
  const sg = Math.sign(mass) || 1;
  let depth = 0;
  let atEdge = false;
  for (const p of pts) {
    const h = -sg * sideOf(f, p);
    if (h <= FOLD_TOL_MM) continue;
    depth = Math.max(depth, h);
    const t = along(f, p);
    if (t > -5 && t < L + 5) atEdge = true;
  }
  if (depth > 0)
    return atEdge
      ? { kind: 'other', detail: 'the outline crosses the fold edge itself' }
      : {
          kind: 'overlap',
          detail: `the half crosses the fold line by ${depth.toFixed(1)} mm — unfolded it overlaps itself`,
        };
  const u = unfold(pts, f);
  if (!u) return { kind: 'other', detail: 'the fold line is not an edge of the outline' };
  const run = dist(u.edge[0], u.edge[1]);
  if (run < 0.8 * L)
    return {
      kind: 'other',
      detail: `the outline follows only ${run.toFixed(0)} of the ${L.toFixed(0)} mm edge`,
    };
  const iss = foldShapeIssue(u.pts, u.edge, pts);
  if (!iss) return { kind: 'unfolds' };
  if (iss.kind === 'self-cross') return { kind: 'overlap', detail: iss.detail };
  if (iss.kind === 'slot') return { kind: 'slot', detail: iss.detail };
  return { kind: 'other', detail: iss.detail };
}

/**
 * The fold line of a half as written: the cut line's own run along the fold edge's line (vertices
 * within `tol` of it) that covers the edge — its two ends. Null when the cut does not run along
 * ≥ 90 % of the edge.
 */
export function halfFoldLine(
  edge: FoldLine,
  cut: readonly PtMm[],
  tol = FOLD_TOL_MM,
): [PtMm, PtMm] | null {
  const n = cut.length;
  const L = dist(edge.a, edge.b);
  if (n < 3 || !(L > 0)) return null;
  const on = cut.map((p) => Math.abs(sideOf(edge, p)) <= tol);
  const start = on.findIndex((v) => !v);
  if (start < 0) return null;
  let best: [number, number] | null = null;
  let bestOv = 0;
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (let m = i; on[m]; m = (m + 1) % n) {
      const t = along(edge, cut[m]);
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
      if ((m + 1) % n === i) break;
    }
    const ov = Math.min(hi, L) - Math.max(lo, 0);
    if (ov > bestOv) {
      bestOv = ov;
      best = [lo, hi];
    }
  }
  if (!best || bestOv < 0.9 * L) return null;
  const u = unit(edge);
  const P = (t: number) => ({ x: edge.a.x + u.x * t, y: edge.a.y + u.y * t });
  return [P(best[0]), P(best[1])];
}
