// pieces/ — a closed outline nothing checked against the print (guard 'not-judged': the sheet has
// no line the program can tell as one size's). Owner, 7 Dec 2026: export stops until the operator
// either shows the size's line with a pen (the guard then judges it) or confirms it «as drawn —
// not checked against the print» (PieceEdit 'as-drawn'), which is written to the manifest and said
// on the check step. The condition is the guard status only — no threshold of any kind.
import type { PieceCandidate, PieceEdit, PieceFamily } from '../types';

export type AsDrawnEdit = Extract<PieceEdit, { kind: 'as-drawn' }>;

/** A closed size the guard could not check, not marked absent. */
export function isUnchecked(c: PieceCandidate): boolean {
  return c.outcome === 'closed' && c.guard?.status === 'not-judged' && !c.operatorAbsent;
}

/** An unchecked size the operator has not confirmed as drawn: it stops the pieces step. */
export function waitsUnchecked(c: PieceCandidate): boolean {
  return isUnchecked(c) && !c.operatorAsDrawn && !c.systemDraft;
}

/** The ranks confirmed as drawn: the last 'as-drawn' edit of each rank holds. */
export function asDrawnRanks(edits: readonly PieceEdit[]): Set<number> {
  const last = new Map<number, boolean>();
  for (const e of edits) if (e.kind === 'as-drawn') last.set(e.rank, e.on);
  return new Set([...last].filter(([, on]) => on).map(([rank]) => rank));
}

/** Lay the confirmations on the families: only the unchecked outlines of a confirmed rank. */
export function applyAsDrawn(families: PieceFamily[], edits: readonly PieceEdit[]): PieceFamily[] {
  const ranks = asDrawnRanks(edits);
  if (!ranks.size) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      if (!ranks.has(c.rank) || !isUnchecked(c)) return c;
      changed = true;
      return { ...c, operatorAsDrawn: true as const };
    });
    return changed ? { ...f, candidates } : f;
  });
}

/** How many exported sizes wait (the step's blocker and the autopilot's stop say the same). */
export function uncheckedWaiting(
  families: readonly PieceFamily[],
  exported: ReadonlySet<number> | null | undefined,
): number {
  const ranks = new Set<number>();
  for (const f of families)
    for (const c of f.candidates)
      if ((!exported || exported.has(c.rank)) && waitsUnchecked(c)) ranks.add(c.rank);
  return ranks.size;
}
