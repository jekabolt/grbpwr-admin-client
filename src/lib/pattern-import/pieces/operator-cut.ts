// pieces/ — a size the operator decided, or one derived from its neighbours, is a cut like any other.
//
// Owner, 4 Dec 2026 (operator-closing-plan, decision 4 and stage 1): such a size stays in the cut on
// layer 1 — the card, CLO and our reader count pieces by it — and what no ink confirms is marked
// there: a copy of the stretch on GRADE_DRAWN and a word on the piece (write/drawn.ts). Only the
// unconfirmed stretches are copied, not the whole ring (owner, 4 Dec): the workshop sees where to
// look. Before this, the three kinds were written only as reference lines outside the garment
// blocks, so the size left the cut silently.
//
// What is unconfirmed:
//   • a held outline the operator accepted as shown — around each place the guard warned about;
//   • an outline rebuilt at a corner — the stretches the operator's edits rebuilt;
//   • a size derived from its two neighbours (gfit/adjacent) — the guard passed it on this size's
//     ink, so only around the places it still warned about.
import { PATIMPORT } from '../types';
import type { Chain, IRText, PieceCandidate, PtMm } from '../types';
import { bboxOf, signedArea } from './geom';
import { ringContent } from './ring-content';

export const UNCONFIRMED = {
  /** Around a guard warning (a point), this much of the ring either way is marked (mm). */
  aroundMm: 5,
};

/** The explicit ring chosen at Pieces. Semantics and its print check must use the same choice. */
export function decidedRing(c: PieceCandidate): PtMm[] | undefined {
  return (
    c.operatorCorner ??
    c.adjacentGrade?.points ??
    (c.systemAccepted || c.systemDraft ? c.outer : undefined)
  );
}

/**
 * The candidate as the cut sees it: an operator ring or a derived ring becomes its closed outline.
 * Undefined when the size is no cut yet — a section accepted while the rest still needs review.
 */
export function cutOf(c: PieceCandidate, sheet?: RingScene): PieceCandidate | undefined {
  const ring = decidedRing(c);
  if (!ring) return c.operatorSection ? undefined : c;
  if (ring.length < 3) return undefined;
  // What lies in the cut is read off the ring that is written. A ring that replaced the fill (a
  // 'tiny' fill rescued by the operator, a size derived from its neighbours) holds what the fill
  // never reached: Oahu BP 14-16's 20 internal lines, printed once for all sizes, were read off a
  // near-empty fill and the size went out without its drills. Its walls stay the fill's; a chain
  // on the ring itself (within the snap) belongs to the cut, not inside it.
  const content =
    sheet && replacedFill(c)
      ? ringContent(ring, sheet.chains, sheet.texts, undefined, PATIMPORT.snapMm)
      : {};
  return {
    ...c,
    ...content,
    outer: ring,
    outcome: 'closed',
    areaMm2: Math.abs(signedArea(ring)),
    bbox: bboxOf(ring),
  };
}

/** The sheet a ring's content is read from (cutOf): its chains and texts. */
export type RingScene = {
  chains: readonly Pick<Chain, 'id' | 'pts'>[];
  texts: readonly Pick<IRText, 'id' | 'bbox'>[];
};

/**
 * The size has a cut: read closed from its ink, confirmed or accepted by the operator, or derived
 * from its neighbours. The same test semantics/build.ts makes (`cutOf`, then 'closed'), so a size
 * the operator rescued counts as present wherever this is asked; its raw `outcome` (tiny, leak)
 * stays the record of what the ink gave. An accepted section alone is no cut yet.
 */
export function hasCut(c: PieceCandidate): boolean {
  return cutOf(c)?.outcome === 'closed';
}

/**
 * The cut is not the fill's outline: the operator's ring or a ring derived from the neighbours
 * replaced it (cutOf). The candidate's walls belong to the fill, never to such a ring. Read from
 * `ringOrigin`, set where the ring is set: an acceptance overwrites `outer` with the accepted ring,
 * so comparing the two said "the fill" for an assembly accepted over a fill on another size's line
 * (Oahu FP 26-28: the 30-32 walls and the 26-28 edge written inside). A candidate built without
 * the field (a hand-made test case, an old snapshot) falls back to that comparison.
 */
export function replacedFill(c: PieceCandidate): boolean {
  const ring = decidedRing(c);
  if (!ring) return false;
  if (c.ringOrigin) return c.ringOrigin === 'ring';
  // only for candidates saved before ringOrigin existed: every place that sets a ring writes it
  return (
    ring.length !== c.outer.length ||
    ring.some((p, i) => Math.abs(p.x - c.outer[i].x) > 1e-6 || Math.abs(p.y - c.outer[i].y) > 1e-6)
  );
}

/** Owner, 7 Dec 2026 («согласен, записывай 0.5 мм»): a cut further than this from the print is a
 *  defect the operator is shown; two rings this close are the same ring (the size ladder). */
export const CUT_TOLERANCE_MM = 0.5;

/** Whose word the cut is, for the piece annotation; undefined for a size read from its ink. */
export function unconfirmedBy(
  c: PieceCandidate,
):
  | { by: 'operator'; shapeFrom?: [number, number]; noPrintMm?: number; beyond?: true }
  | { by: 'grade'; from: [number, number] }
  | undefined {
  // stage 3: a prediction the operator took is the operator's word, with its anchors kept
  if (c.operatorCorner && c.operatorShape)
    return {
      by: 'operator',
      shapeFrom: c.operatorShape.from,
      noPrintMm: c.operatorShape.noPrintMm,
      ...(c.operatorShape.beyond ? { beyond: true as const } : {}),
    };
  if (c.operatorCorner) return { by: 'operator' };
  if (c.adjacentGrade) return { by: 'grade', from: c.adjacentGrade.from };
  return undefined;
}

/** The stretches of the cut ring (sheet frame) no ink confirms; empty for a size read from ink. */
export function unconfirmedStretches(c: PieceCandidate): PtMm[][] {
  if (c.systemDraft?.stretches && !c.operatorCorner && !c.adjacentGrade) {
    return c.systemDraft.stretches
      .filter((s) => s.method !== 'verified-bridge')
      .map((s) =>
        s.end === 0 ? [...c.outer.slice(s.start), c.outer[0]] : c.outer.slice(s.start, s.end + 1),
      );
  }
  const by = unconfirmedBy(c);
  if (!by) return [];
  const ring = decidedRing(c);
  if (!ring || ring.length < 3) return [];
  const out: PtMm[][] = by.by === 'operator' ? (c.operatorPatches ?? []).map((p) => [...p]) : [];
  const guard = by.by === 'operator' ? c.operatorAccepted?.guard : c.adjacentGrade?.guard;
  for (const f of guard?.issues ?? []) {
    const around = stretchAround(ring, f.at, UNCONFIRMED.aroundMm);
    if (around) out.push(around);
  }
  return out.filter((s) => s.length >= 2);
}

/** The ring from `mm` before the point nearest `at` to `mm` after it, following the ring. */
function stretchAround(ring: readonly PtMm[], at: PtMm, mm: number): PtMm[] | undefined {
  const n = ring.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const L = cum[n];
  if (!(L > 0)) return undefined;
  let best = { s: 0, d: Infinity };
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(a.x + dx * t - at.x, a.y + dy * t - at.y);
    if (d < best.d) best = { s: cum[i] + t * (cum[i + 1] - cum[i]), d };
  }
  const half = Math.min(mm, L / 2 - 1e-6);
  const point = (s: number): PtMm => {
    const u = ((s % L) + L) % L;
    let i = 0;
    while (i < n - 1 && cum[i + 1] <= u) i++;
    const seg = cum[i + 1] - cum[i];
    const k = seg > 0 ? (u - cum[i]) / seg : 0;
    const a = ring[i];
    const b = ring[(i + 1) % n];
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };
  const s0 = best.s - half;
  const s1 = best.s + half;
  const out = [point(s0)];
  // the ring's own vertices strictly inside (s0, s1), in order, across the seam if need be
  for (let lap = -1; lap <= 1; lap++)
    for (let i = 0; i < n; i++) {
      const s = cum[i] + lap * L;
      if (s > s0 && s < s1) out.push(ring[i]);
    }
  out.push(point(s1));
  return out;
}
