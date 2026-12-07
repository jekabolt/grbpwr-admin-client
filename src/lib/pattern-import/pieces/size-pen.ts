// pieces/ — stage 3 (owner OK 7 Dec 2026): «Show me the line of size N».
//
// The operator clicks one line of size N; the lines drawn the same way become size N's. No new
// recognition: "drawn the same way" is what the program already uses.
//   · a PDF dash (the stroke's own dash array, a printed legend's kind of pen): the pen key of
//     `guard/legend-pen.ts` — `polygonPen` with the clicked stroke's dash as the key of size N;
//   · a rhythm built of separate sub-paths (palto: every size has one PDF style): the line's look —
//     its signature (chains/motif) within `LOOK.minCos` of the clicked line's, the test
//     `clusterLooks` joins a look by (`LOOK.attachCos` for a line whose rhythm is unreliable).
// Nothing is applied here: this module lists what one click would give to size N, for the
// operator's preview; the answer itself is a line answer (chainAssign) or a size pen (assemble).
import type { ChainId, ChainSet, PieceFamily, PtMm, SeedId, Style } from '../types';
import { LOOK } from '../chains/classify';
import { lookSig } from '../chains/make';
import { cosine } from '../chains/motif';
import type { PrintedDash } from '../sizes/printed-dash';
import { polygonPen } from './guard/legend-pen';

export type PenMode = 'dash' | 'rhythm';

export type PenPick = {
  mode: PenMode;
  /** The line the operator clicked. */
  chain: ChainId;
  /** Every line drawn the same way, in the scope asked (the clicked one included). */
  chains: ChainId[];
  /** dash: the pen key the clicked stroke gives size N. */
  pen?: PrintedDash;
};

/** The pen of a dashed PDF stroke, as a legend key of `size` (printed-dash `pen`). */
export function dashPen(style: Style, size: string): PrintedDash | undefined {
  if (!style.dash?.length || style.fill || !style.strokeRgb) return undefined;
  // the key keeps the stroke's own period length: `polygonPen` compares it to raw style dashes and
  // skips a key of another length (Tansy, 8 Dec: [9.88, 1.06, 0.35, 1.06, 0, 0] lit no line at all
  // when its trailing zero pair was trimmed off the key)
  const dash = style.dash.map((x) => (x < 0.02 ? 0 : x));
  return { size, dash, width: style.widthMm };
}

const midOf = (pts: readonly PtMm[]) => pts[pts.length >> 1];
const inBox = (p: PtMm, b: Box) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** The region one piece covers: every outline and prediction of its sizes. */
export function pieceBox(f: Pick<PieceFamily, 'candidates'>): Box | undefined {
  const pts = f.candidates.flatMap((c) => [...c.outer, ...(c.gradeHint?.pred ?? [])]);
  if (!pts.length) return undefined;
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}

/**
 * What a click on one of `near` (lines within the click's reach, nearest first) gives size `size`:
 * the mode, and the lines drawn the same way — on the whole sheet, or inside `box` only.
 * Undefined when no line under the click has a pen of either kind.
 */
export function penPick(
  set: Pick<ChainSet, 'chains'>,
  styles: readonly Style[],
  near: readonly { id: ChainId; d: number }[],
  size: string,
  box?: Box,
): PenPick | undefined {
  const styleOf = new Map(styles.map((s) => [s.id, s]));
  const inScope = (id: ChainId) => !box || inBox(midOf(set.chains[id].pts), box);
  for (const { id } of [...near].sort((a, b) => a.d - b.d)) {
    const c = set.chains[id];
    if (!c) continue;
    const style = styleOf.get(c.style);
    const pen = style && dashPen(style, size);
    if (pen) {
      const chains = set.chains
        .filter((x) => {
          const st = styleOf.get(x.style);
          return !!st && polygonPen(st, [pen]) === size && inScope(x.id);
        })
        .map((x) => x.id);
      return { mode: 'dash', chain: id, chains, pen };
    }
    const sig = lookSig.get(c.pts);
    if (!sig) continue;
    const chains = set.chains
      .filter((x) => {
        if (!inScope(x.id)) return false;
        const s = lookSig.get(x.pts);
        if (!s) return false;
        const min = s.reliable && sig.reliable ? LOOK.minCos : LOOK.attachCos;
        return x.id === id || cosine(s.vec, sig.vec) >= min;
      })
      .map((x) => x.id);
    return { mode: 'rhythm', chain: id, chains };
  }
  return undefined;
}

/** The pieces whose region holds at least one of `chains` (by the line's middle point). */
export function piecesOn(
  set: Pick<ChainSet, 'chains'>,
  families: readonly PieceFamily[],
  chains: readonly ChainId[],
): SeedId[] {
  const mids = chains.map((id) => midOf(set.chains[id].pts));
  return families.flatMap((f) => {
    const b = pieceBox(f);
    return b && mids.some((p) => inBox(p, b)) ? [f.seed] : [];
  });
}

/** Closed outlines of another size built on any of `chains`: they may open after the rebuild. */
export function outlinesOn(
  families: readonly PieceFamily[],
  chains: readonly ChainId[],
  rank: number,
): { seed: SeedId; rank: number }[] {
  const ids = new Set(chains);
  return families.flatMap((f) =>
    f.candidates
      .filter((c) => c.rank !== rank && c.outcome === 'closed' && c.walls.some((w) => ids.has(w)))
      .map((c) => ({ seed: f.seed, rank: c.rank })),
  );
}
