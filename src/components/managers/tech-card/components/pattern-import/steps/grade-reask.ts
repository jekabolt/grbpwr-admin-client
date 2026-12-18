// b9, 6 Dec (answer 1): a grade question's key carries the whole piece's geometry (grade-shape.ts
// `geo`, «a changed outline asks again»), so a saved place edit asks that piece's questions again.
// That stays — an answer on the old line may land on another line of the new one. Display only:
// the window says how many answers a save will ask again, and a question asked again shows the
// earlier answer first, for the operator to press. Nothing here gives an answer.
import type { GradeAnswer, GradeAsk } from 'lib/pattern-import/types';

type Answers = Readonly<Record<string, GradeAnswer>> | undefined;

/** `<kind>|<seed>|<size or feature>` — the part of a key a changed outline does not change. */
const stem = (key: string) => key.split('|').slice(0, 3).join('|');

/** The answers in force for one piece: its open questions that already have an answer. */
export function answersOnPiece(
  asks: readonly GradeAsk[] | undefined,
  answers: Answers,
  seed: number,
) {
  return (asks ?? []).filter((a) => a.seed === seed && answers?.[a.key] != null).length;
}

/**
 * The answer given to this question before the piece's outline changed: the latest answer under
 * another key with the same kind, piece and size (or feature). Null when there is none.
 */
export function earlierAnswer(answers: Answers, key: string): GradeAnswer | null {
  if (!answers || answers[key] != null) return null;
  const s = stem(key);
  let found: GradeAnswer | null = null;
  for (const [k, v] of Object.entries(answers)) if (k !== key && stem(k) === s) found = v;
  return found;
}

/** The choices with the earlier answer first (unchanged otherwise: the operator still presses). */
export function earlierFirst<T extends { answer: GradeAnswer }>(
  choices: readonly T[],
  earlier: GradeAnswer | null,
): T[] {
  if (!earlier) return [...choices];
  return [
    ...choices.filter((c) => c.answer === earlier),
    ...choices.filter((c) => c.answer !== earlier),
  ];
}
