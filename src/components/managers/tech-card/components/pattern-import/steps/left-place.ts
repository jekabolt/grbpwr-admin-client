// b9, 7 Dec (A): an open «left» row always shows its own place on the sheet; the overview shows
// none. What the candidate records, in this order: the leak's mouth, the outline check's points on
// a held outline, the walk's point. With no point, the outline the program tried (the grade
// prediction) is drawn instead. Display only: nothing here decides or changes a check.
import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';

export type RowPlace = {
  /** The points to frame and mark, in order («1 of N»). */
  places: PtMm[];
  /** No point: the ring the program tried (sheet mm), drawn dashed. */
  tried: PtMm[] | null;
};

export function rowPlace(c: PieceCandidate | undefined): RowPlace {
  if (!c || c.adjacentGrade) return { places: [], tried: null };
  const places: PtMm[] = [];
  if (c.leakAt) places.push(c.leakAt);
  else if (c.outcome === 'closed' && c.guard?.status === 'held')
    places.push(...c.guard.issues.map((i) => i.at));
  else if (c.nest?.at) places.push(c.nest.at);
  const pred = c.gradeHint?.pred;
  return { places, tried: !places.length && pred && pred.length > 2 ? pred : null };
}
