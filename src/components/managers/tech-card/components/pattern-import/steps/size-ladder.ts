// «Sizes of this piece» (b9, 7 Dec; mockup pieces-size-ladder-mockup.html): every size of the
// selected piece with its state and the area of its cut, so a missing size, a copy of another size
// and a size smaller than the one before are seen at once. Display only: the states are read off
// the candidates as the session holds them; nothing here decides a check.
import { waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';
import { signedArea } from 'lib/pattern-import/pieces/geom';
import { hasCut } from 'lib/pattern-import/pieces/operator-cut';
import type { PieceCandidate, PieceFamily, PtMm } from 'lib/pattern-import/types';

export type SizeState =
  /** read from the print and passed the outline check */
  | 'read'
  /** read from the print; nothing could check it against the print (guard 'not-judged') */
  | 'unchecked'
  /** read, but the outline check held it: there are places to look at */
  | 'held'
  /** closed by the operator: «how» says how */
  | 'built'
  /** confirmed as drawn by the operator, not checked against the print */
  | 'as-drawn'
  /** derived by the program from the sizes around it */
  | 'derived'
  /** the operator said the size is not in this piece */
  | 'absent'
  /** no closed outline */
  | 'none';

export type LadderRow = {
  rank: number;
  state: SizeState;
  /** The state in words, for the row. */
  how: string;
  /** The cut's ring (sheet mm), null when the size has none. */
  ring: PtMm[] | null;
  areaMm2: number | null;
  /** The size this one is cut exactly as (the same ring). */
  sameAs?: number;
  candidate: PieceCandidate;
};

const ringOf = (c: PieceCandidate): PtMm[] | null => {
  if (!hasCut(c)) return null;
  const r = c.operatorCorner ?? c.adjacentGrade?.points ?? c.outer;
  return r.length > 2 ? r : null;
};

function stateOf(
  c: PieceCandidate,
  family: PieceFamily,
  label: (rank: number) => string,
): Pick<LadderRow, 'state' | 'how' | 'sameAs'> {
  if (c.operatorAbsent) return { state: 'absent', how: 'not in this piece' };
  if (!hasCut(c)) return { state: 'none', how: 'no line' };
  if (c.operatorAsDrawn) return { state: 'as-drawn', how: 'as drawn — not checked' };
  if (c.operatorLine?.outlineOf != null)
    return {
      state: 'built',
      how: `closed by you: the same outline as size ${label(c.operatorLine.outlineOf)}`,
      sameAs: c.operatorLine.outlineOf,
    };
  if (c.operatorLine) return { state: 'built', how: 'closed by you: built from its strokes' };
  if (c.operatorShape)
    return {
      state: 'built',
      how: `closed by you: graded from sizes ${c.operatorShape.from.map(label).join(' and ')}`,
    };
  if (c.operatorCorner) return { state: 'built', how: 'closed by you' };
  if (c.adjacentGrade)
    return {
      state: 'derived',
      how: `derived from sizes ${c.adjacentGrade.from.map(label).join(' and ')}`,
    };
  if (c.guard?.status === 'held' && waitsForOperator(c, family))
    return { state: 'held', how: 'read, to look at' };
  if (c.guard?.status === 'not-judged')
    return { state: 'unchecked', how: 'read · not checked against the print' };
  return { state: 'read', how: 'read from the print' };
}

/** The sizes of one piece, smallest first; `ranks` = the sizes the file writes (all when null). */
export function ladderRows(
  family: PieceFamily,
  ranks: ReadonlySet<number> | null,
  label: (rank: number) => string,
): LadderRow[] {
  return family.candidates
    .filter((c) => !ranks || ranks.has(c.rank))
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((c) => {
      const ring = ringOf(c);
      return {
        rank: c.rank,
        ...stateOf(c, family, label),
        ring,
        areaMm2: ring ? Math.abs(signedArea(ring)) : null,
        candidate: c,
      };
    });
}

const ringKey = (r: readonly PtMm[]) =>
  r.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

/**
 * What the list says at once (mockup item 4): sizes cut exactly as another size, and a size whose
 * cut is smaller than the size before it. The sizes compared are those with a cut, in order.
 */
export function ladderWarnings(rows: readonly LadderRow[]): {
  same: [number, number][];
  shrinks: [number, number][];
} {
  const same: [number, number][] = [];
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (!r.ring) continue;
    const other = r.sameAs ?? seen.get(ringKey(r.ring));
    if (other != null && other !== r.rank) same.push([r.rank, other]);
    else seen.set(ringKey(r.ring), r.rank);
  }
  const shrinks: [number, number][] = [];
  let prev: LadderRow | null = null;
  for (const r of rows) {
    if (r.areaMm2 == null) continue;
    // a copy is said once, as a copy, not again as «not growing»
    if (prev && prev.areaMm2 != null && r.areaMm2 < prev.areaMm2 && r.sameAs == null)
      shrinks.push([r.rank, prev.rank]);
    prev = r;
  }
  return { same, shrinks };
}
