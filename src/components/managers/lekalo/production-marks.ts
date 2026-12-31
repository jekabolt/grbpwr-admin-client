import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { markDecisions, misplacedMarks, type MarkDecision, type SourceMark } from './native-marks';
import type { ShirtPieceEdits } from './piece-edits';
import { productionLayers } from './production-layers';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { Tolerance } from './contour-seams';
import { checkShirtSize } from './size-range';

export type ReviewMark = {
  id: string;
  mark: SourceMark;
  choice?: MarkDecision;
  key: string;
  cut: Point[];
  seam: Point[] | null;
};

// Use the raw index even after converting earlier notches into internal lines.
// A re-indexed list of the current production notches is not an edit address.
export function reviewMarks(base: ShirtFixture, edits: ShirtPieceEdits): ReviewMark[] {
  return base.tableProjection.pieces.flatMap((piece) => {
    const id = piece.pieceId;
    const { cut, seam, pendingCut, features } = productionLayers(base, piece);
    const marks = misplacedMarks({ cut, seam, pendingCut, notches: features?.notches ?? [] });
    return marks.map((mark) => ({
      id,
      mark,
      key: JSON.stringify([id, mark.key]),
      cut,
      seam,
      choice: edits[id]?.nativeMarks?.find((d) => d.key === mark.key),
    }));
  });
}

export function changeSourceMark(
  edits: ShirtPieceEdits,
  item: ReviewMark,
  decision: MarkDecision | undefined,
) {
  if (decision && decision.key !== item.mark.key) throw Error('Review the original mark.');
  const current = edits[item.id]?.nativeMarks ?? [];
  return markDecisions(current, decision ?? { key: item.mark.key, action: 'edge' }, !decision);
}

export function placedMarkIndex(rows: ReviewMark[], item: ReviewMark) {
  return (
    item.mark.index -
    rows.filter(
      (r) => r.id === item.id && r.mark.index < item.mark.index && r.choice?.action === 'internal',
    ).length
  );
}

export function checkPlacedMark(f: ShirtFixture, rows: ReviewMark[], item: ReviewMark) {
  const piece = f.tableProjection.pieces.find((p) => p.pieceId === item.id);
  if (!piece) throw Error('Missing production piece.');
  const { features, cut, pendingCut } = productionLayers(f, piece);
  const index = placedMarkIndex(rows, item);
  const notch = features?.notches[index];
  if (
    !notch ||
    notch.origin !== 'operator' ||
    pendingCut ||
    closestOnPolyline(notch.at, cut, true).d >= 0.1
  )
    throw Error('Cut changed. Review the allowance before placing this notch.');
  if (
    features?.notches.some(
      (n, i) => i !== index && Math.hypot(n.at.x - notch.at.x, n.at.y - notch.at.y) < 1.5,
    )
  )
    throw Error('Two notches would overlap.');
  return notch;
}

export function checkMarkSeams(
  f: ShirtFixture,
  id: string,
  tolerance: Tolerance,
  skipped: ReadonlySet<string>,
) {
  return checkShirtSize(f, tolerance.unit, tolerance.limit)
    .filter(({ seam }) =>
      [seam.sideA, seam.sideB, ...(seam.sideATail ?? []), ...(seam.sideBTail ?? [])].some(
        (side) => side.pieceId === id,
      ),
    )
    .map(({ seam, notchCount, notchIssue, lengthIssue, report }) => ({
      id: seam.id,
      name: seam.name,
      pairs: notchCount,
      issue: skipped.has(seam.id)
        ? 'Excluded'
        : notchIssue ??
          (lengthIssue
            ? 'Review length'
            : report.source === 'No target'
              ? 'No ease target'
              : undefined),
    }));
}
