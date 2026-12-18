// pieces/size-ladder — stage 2 (owner via b9, 7 Dec 2026): the size ladder. The operator names two sizes of a
// piece he trusts (A and B); every other size he picks gets the grade between them — the same pair
// model the repair uses (gfit predictPair, stacked frame), from HIS anchors, not the program's.
//
// An anchor is a size whose cut came from this size's own lines: read from the print, or built by
// the operator from its strokes or by hand. A copy of another size (outline-of, shape-from), a
// prediction (adjacentGrade, gradeHint) and «as drawn» are never anchors — a ladder resting on a
// guess would only spread it.
//
// `ladderPreview` measures, it records nothing; `ladderEdit` is the edit one size takes (one edit
// per size: each is undone on its own); `applyLadder` lays the edits on, and drops one whose anchors
// changed since (its key no longer matches) — no silent re-grade.
import { fingerprint } from '../fabrics/draft';
import type { PieceCandidate, PieceEdit, PieceFamily, PtMm } from '../types';
import { outlineOf, predictPair } from './gfit/checks';
import { bboxOf, signedArea } from './geom';
import { placeOutline } from './ink-contour/corner';
import { CUT_TOLERANCE_MM } from './operator-cut';
import { measureShape, type InkPolylines } from './shape-from';

export type LadderEdit = Extract<PieceEdit, { kind: 'ladder' }>;

/** Why a size can or cannot carry the ladder. */
export type AnchorWhy =
  | 'print'
  | 'strokes'
  | 'hand'
  | 'copy'
  | 'prediction'
  | 'as-drawn'
  | 'ladder'
  | 'open';

/** The size's own cut, when it can be an anchor; else why not. */
export function anchorOf(c: PieceCandidate): { ok: boolean; why: AnchorWhy; ring?: PtMm[] } {
  if (c.systemDraft) return { ok: false, why: 'prediction' };
  if (c.operatorLadder) return { ok: false, why: 'ladder' };
  if (c.operatorAsDrawn) return { ok: false, why: 'as-drawn' };
  if (c.operatorShape || c.operatorLine?.outlineOf != null) return { ok: false, why: 'copy' };
  if (c.adjacentGrade) return { ok: false, why: 'prediction' };
  const ring = placeOutline(c);
  if (!ring || ring.length < 3) return { ok: false, why: 'open' };
  if (c.operatorLine) return { ok: true, why: 'strokes', ring };
  if (c.operatorCorner) return { ok: true, why: 'hand', ring };
  return { ok: true, why: 'print', ring };
}

/** The version of the two anchor rings: a changed anchor no longer takes the earlier ladder. */
export function ladderKey(seed: number, a: readonly PtMm[], b: readonly PtMm[]) {
  const r = (p: readonly PtMm[]) => p.map((q) => [Math.round(q.x * 100), Math.round(q.y * 100)]);
  return fingerprint(JSON.stringify([seed, r(a), r(b)]));
}

/** Largest distance from any point of `p` to the ring `q` (one-sided, sampled at its vertices). */
function farthest(p: readonly PtMm[], q: readonly PtMm[]): number {
  let worst = 0;
  for (const x of p) {
    let best = Infinity;
    for (let i = 0; i < q.length; i++) {
      const a = q[i];
      const b = q[(i + 1) % q.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x.x - a.x) * dx + (x.y - a.y) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(a.x + dx * t - x.x, a.y + dy * t - x.y));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

export type LadderRow = {
  rank: number;
  /** anchor: A or B; built: the ladder has a ring for it; refused: it has none (why). */
  state: 'anchor' | 'built' | 'refused';
  why?: string;
  /** What the size is now (anchorOf's why): a size read from the print is not offered by default. */
  now: AnchorWhy;
  pts?: PtMm[];
  areaMm2?: number;
  /** The size already has a cut within CUT_TOLERANCE_MM of the ladder's: nothing would change. */
  sameRing?: boolean;
  /** Its distance from the cut the size has now, mm (both ways), when it has one. */
  fromNowMm?: number;
  /** Outside A..B: extrapolated. */
  extrapolated?: boolean;
  /** Area not between its neighbours' (the ladder must grow with the size). */
  outOfOrder?: boolean;
  /**
   * In the batch «build the N missing sizes» by default: built, not the same ring, not read from
   * the print, not extrapolated (beyond A..B only on the operator's word).
   */
  pick?: boolean;
  /** Measured against the print: how much of it has no printed line under it. */
  noPrintMm?: number;
  noPrint?: PtMm[][];
};

export type LadderPreview = {
  seed: number;
  from: [number, number];
  key?: string;
  /** Set when the ladder cannot be built at all. */
  refused?: string;
  rows: LadderRow[];
};

/**
 * The ladder of a piece from anchors `a` and `b` (ranks), measured, not recorded. `ink`: every
 * printed line of the sheet (to say how much of each ring has print under it); optional.
 */
export function ladderPreview(
  f: PieceFamily,
  a: number,
  b: number,
  ink?: InkPolylines,
): LadderPreview {
  const [r1, r2] = a < b ? [a, b] : [b, a];
  const by = new Map(f.candidates.map((c) => [c.rank, c]));
  const ca = by.get(r1);
  const cb = by.get(r2);
  const base: LadderPreview = { seed: f.seed, from: [r1, r2], rows: [] };
  if (r1 === r2 || !ca || !cb) return { ...base, refused: 'two different sizes of the piece' };
  const A = anchorOf(ca);
  const B = anchorOf(cb);
  const bad = [
    [r1, A],
    [r2, B],
  ].find(([, x]) => !(x as ReturnType<typeof anchorOf>).ok) as
    | [number, ReturnType<typeof anchorOf>]
    | undefined;
  if (bad) return { ...base, refused: `size #${bad[0] + 1} cannot carry it (${bad[1].why})` };
  const oa = outlineOf(A.ring!);
  const ob = outlineOf(B.ring!);
  if (!oa || !ob) return { ...base, refused: 'an anchor outline could not be read' };
  const key = ladderKey(f.seed, A.ring!, B.ring!);
  const rows: LadderRow[] = f.candidates
    .slice()
    .sort((x, y) => x.rank - y.rank)
    .map((c) => {
      const now = anchorOf(c);
      if (c.rank === r1 || c.rank === r2)
        return {
          rank: c.rank,
          state: 'anchor',
          now: now.why,
          pts: now.ring,
          areaMm2: Math.abs(signedArea(now.ring!)),
        };
      const P = predictPair(oa, ob, (c.rank - r1) / (r2 - r1), r2 - r1, 'stacked');
      if (!P || P.pts.length < 3)
        return {
          rank: c.rank,
          state: 'refused',
          now: now.why,
          why: 'the two anchors do not match corner to corner',
        };
      const pts = P.pts;
      const cur = placeOutline(c);
      const fromNowMm =
        cur && cur.length > 2 ? Math.max(farthest(pts, cur), farthest(cur, pts)) : undefined;
      const m = ink ? measureShape(pts, ink, []) : undefined;
      return {
        rank: c.rank,
        state: 'built',
        now: now.why,
        pts,
        areaMm2: Math.abs(signedArea(pts)),
        ...(fromNowMm != null ? { fromNowMm, sameRing: fromNowMm <= CUT_TOLERANCE_MM } : {}),
        ...(c.rank < r1 || c.rank > r2 ? { extrapolated: true } : {}),
        ...(m ? { noPrintMm: Math.round(m.noPrintMm), noPrint: m.noPrint } : {}),
      };
    });
  // the ladder grows with the size: an area not between its neighbours' is said
  const withArea = rows.filter((r) => r.areaMm2 != null);
  const grows =
    withArea.length > 1 && withArea[withArea.length - 1].areaMm2! >= withArea[0].areaMm2!;
  withArea.forEach((r, i) => {
    const prev = withArea[i - 1]?.areaMm2;
    const next = withArea[i + 1]?.areaMm2;
    const ok = (x?: number, y?: number) => x == null || y == null || (grows ? x <= y : x >= y);
    if (r.state === 'built' && !(ok(prev, r.areaMm2) && ok(r.areaMm2, next))) r.outOfOrder = true;
  });
  // outOfOrder and extrapolated are warnings in the preview, never a refusal or a correction
  for (const r of rows)
    if (r.state === 'built')
      r.pick =
        !r.sameRing &&
        !r.extrapolated &&
        r.now !== 'print' &&
        r.now !== 'strokes' &&
        r.now !== 'hand';
  return { ...base, key, rows };
}

/** The edit one size takes from a preview (one per size), or undefined for a row with no ring. */
export function ladderEdit(p: LadderPreview, rank: number): LadderEdit | undefined {
  const row = p.rows.find((r) => r.rank === rank);
  if (!p.key || !row || row.state !== 'built') return undefined;
  return {
    kind: 'ladder',
    seed: p.seed,
    rank,
    from: p.from,
    key: p.key,
    noPrint: row.noPrint ?? [],
    noPrintMm: row.noPrintMm ?? 0,
    ...(row.extrapolated ? { beyond: true as const } : {}),
  };
}

/**
 * Each size's latest ladder edit, while its anchors still have the rings it was built from: the
 * ring becomes the operator's cut, the stretches with no print its unconfirmed patches.
 */
export function applyLadder(families: PieceFamily[], edits: readonly PieceEdit[]): PieceFamily[] {
  const all = edits.filter((e): e is LadderEdit => e.kind === 'ladder');
  if (!all.length) return families;
  return families.map((f) => {
    const mine = all.filter((e) => e.seed === f.seed);
    if (!mine.length) return f;
    const previews = new Map<string, LadderPreview>();
    let changed = false;
    const candidates = f.candidates.map((c) => {
      const e = mine.findLast((x) => x.rank === c.rank);
      if (!e) return c;
      const k = e.from.join(',');
      // anchors are read from the family before any ladder edit of this call lands
      const p = previews.get(k) ?? ladderPreview(f, e.from[0], e.from[1]);
      previews.set(k, p);
      const row = p.rows.find((r) => r.rank === c.rank);
      if (p.key !== e.key || !row?.pts || row.state !== 'built') {
        // not laid on: the size is open again, and says why (not silently re-graded)
        changed = true;
        const [a, b] = e.from;
        return {
          ...c,
          operatorLadderStale: {
            from: e.from,
            why: p.refused
              ? `the ladder from sizes #${a + 1} and #${b + 1} no longer holds: ${p.refused}`
              : `size #${a + 1} or #${b + 1} changed since the ladder was built`,
          },
        };
      }
      changed = true;
      const ring = row.pts.slice();
      return {
        ...c,
        operatorCorner: ring,
        operatorPatches: e.noPrint.map((s) => s.slice()),
        ringOrigin: 'ring' as const,
        // for the gate, the check and the manifest it is a taken shape, exactly as shape-from
        operatorShape: {
          from: e.from,
          key: e.key,
          noPrintMm: e.noPrintMm,
          ...(e.beyond ? { beyond: true as const } : {}),
        },
        operatorLadder: { from: e.from, key: e.key, noPrintMm: e.noPrintMm },
        ...(c.outcome === 'closed'
          ? { outer: ring, areaMm2: Math.abs(signedArea(ring)), bbox: bboxOf(ring) }
          : {}),
      };
    });
    return changed ? { ...f, candidates } : f;
  });
}
