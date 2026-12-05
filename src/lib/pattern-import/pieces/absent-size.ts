// pieces/ — stage 2: the operator's "this size is not here". An open size of a piece (a fill that
// leaked, stayed tiny, was refused) is either still to be closed or has nothing to close: the piece
// has no such size, or the file does not draw it. The second answer is a decision, not a failure:
// the size leaves the cut and the manifest lists it in `absentSizes` with the reason, so G25 reads
// it as decided instead of as a size lost silently. Undo = the edit removed.
import type { AbsentReason, PieceCandidate, PieceEdit, PieceFamily } from '../types';
import { hasCut } from './operator-cut';

export type AbsentSizeEdit = Extract<PieceEdit, { kind: 'absent-size' }>;

/** The edit for one open size; undefined for a size that has a cut (it is not absent). */
export function absentSizeEdit(
  c: PieceCandidate,
  reason: AbsentReason,
): AbsentSizeEdit | undefined {
  if (hasCut(c)) return undefined;
  return { kind: 'absent-size', seed: c.seed, rank: c.rank, reason };
}

/**
 * Each pair's latest mark, laid on the families. A size that has a cut meanwhile (closed by a
 * reseed, rebuilt by the operator) keeps its cut: the mark no longer applies.
 */
export function applyAbsentSizes(
  families: PieceFamily[],
  edits: readonly PieceEdit[],
): PieceFamily[] {
  const marks = edits.filter((e): e is AbsentSizeEdit => e.kind === 'absent-size');
  if (!marks.length) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      const m = marks.findLast((e) => e.seed === c.seed && e.rank === c.rank);
      if (!m || hasCut(c)) return c;
      changed = true;
      return { ...c, operatorAbsent: { reason: m.reason } };
    });
    return changed ? { ...f, candidates } : f;
  });
}

/** The manifest's operator pairs for one scope: every marked size of each spec's seed. */
export function absentPairs(
  specs: readonly { identity: string; seed: number }[],
  families: readonly PieceFamily[],
  tokenOf: (rank: number) => string | undefined,
): { identity: string; token: string; reason: AbsentReason }[] {
  const out: { identity: string; token: string; reason: AbsentReason }[] = [];
  for (const spec of specs) {
    const f = families.find((x) => x.seed === spec.seed);
    for (const c of f?.candidates ?? []) {
      const token = c.operatorAbsent ? tokenOf(c.rank) : undefined;
      if (token) out.push({ identity: spec.identity, token, reason: c.operatorAbsent!.reason });
    }
  }
  return out;
}
