// pieces/ — stage 2: the operator's "this size is not here". An open size of a piece (a fill that
// leaked, stayed tiny, was refused) is either still to be closed or has nothing to close. Two
// answers, two mechanisms: «not in this piece» is this edit — the size leaves this piece's cut and
// the manifest lists it in `absentSizes` with the reason, so G25 reads it as decided instead of as a
// size lost silently (undo = the edit removed); «not in this file» is the sizes step's «leave
// out» for the whole file (`absentActions`).
import type {
  AbsentLogEntry,
  AbsentReason,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
} from '../types';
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

/**
 * The two answers on an open size, by what they do: mark this pair absent (an edit), or go to the
 * sizes step to leave the size out of the whole file. None for a size with a cut.
 */
export type AbsentAction =
  | { kind: 'not-in-piece'; edit: AbsentSizeEdit }
  | { kind: 'not-in-file'; rank: number; to: 'sizes' };

export function absentActions(c: PieceCandidate): AbsentAction[] {
  const edit = absentSizeEdit(c, 'not-in-piece');
  if (!edit) return [];
  return [
    { kind: 'not-in-piece', edit },
    { kind: 'not-in-file', rank: c.rank, to: 'sizes' },
  ];
}

const pairKey = (e: { seed: number; rank: number }) => `${e.seed}/${e.rank}`;

/**
 * The journal lines one change of the edit list makes: a pair marked (in `next`, not in `prev`)
 * and a pair taken back (in `prev`, not in `next`) — whichever way it was taken back (the quiet
 * line's undo, the card's «Undo: the size is here»).
 */
export function absentLogStep(
  prev: readonly PieceEdit[],
  next: readonly PieceEdit[],
  at: string,
): AbsentLogEntry[] {
  const marks = (es: readonly PieceEdit[]) => {
    const m = new Map<string, AbsentSizeEdit>();
    for (const e of es) if (e.kind === 'absent-size') m.set(pairKey(e), e);
    return m;
  };
  const before = marks(prev);
  const after = marks(next);
  const out: AbsentLogEntry[] = [];
  for (const [k, e] of after)
    if (!before.has(k)) out.push({ seed: e.seed, rank: e.rank, reason: e.reason, at });
  for (const [k, e] of before)
    if (!after.has(k)) out.push({ seed: e.seed, rank: e.rank, reason: e.reason, undone: true, at });
  return out;
}

/** What «not in this file» does, said before the operator is sent to the sizes step. */
export const leaveOutConsequence = (size: string) =>
  `the sizes step reads the pieces again: size ${size} leaves every piece of the file, and the ` +
  `decisions about size ${size} on other pieces go with it; your other decisions stay`;
