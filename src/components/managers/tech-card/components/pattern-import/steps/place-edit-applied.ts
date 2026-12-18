import type { PieceCandidate, PieceEdit } from 'lib/pattern-import/types';

export function placeEditApplied(
  c: PieceCandidate,
  lastEdit: PieceEdit | undefined,
  editIndex: number,
) {
  if (c.placeRefused?.some((refusal) => refusal.edit === editIndex)) return false;
  return (
    lastEdit?.kind !== 'corner' ||
    !lastEdit.expectedResultPatch ||
    c.operatorPatches?.some(
      (patch) =>
        patch.length === lastEdit.expectedResultPatch!.length &&
        patch.every((pt, i) => {
          const dest = lastEdit.expectedResultPatch![i];
          return Math.hypot(pt.x - dest.x, pt.y - dest.y) <= 1e-6;
        }),
    )
  );
}
