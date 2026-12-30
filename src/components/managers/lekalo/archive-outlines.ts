import type { ShirtProjectDocument } from './export-project';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { sameCut } from './outline-readback';

function outline(piece: { contours: readonly { vertices: readonly { pointMm: ShirtPoint }[] }[] }) {
  const points = piece.contours[0]!.vertices.map((v) => v.pointMm);
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.max(top, y);
    bottom = Math.min(bottom, y);
  }
  return {
    points,
    width: right - left,
    height: top - bottom,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
  };
}

// project.pieces is the saved snapshot. A successful replay of editable
// operations is not sufficient if it reconstructs a different pattern.
export function archiveOutlineChanges(
  project: Pick<ShirtProjectDocument, 'pieces'>,
  fixture: ShirtFixture,
) {
  const byId = new Map(fixture.pieces.map((p) => [p.pieceId, p]));
  return project.pieces.flatMap((piece) => {
    const current = byId.get(piece.pieceId);
    if (!current) throw Error('Missing archived piece ' + piece.block);
    const saved = outline(piece);
    const editable = outline(current);
    if (sameCut(saved.points, editable.points)) return [];
    return [{ id: piece.pieceId, name: piece.displayName ?? piece.block, saved, editable }];
  });
}
export type ArchiveChanges = ReturnType<typeof archiveOutlineChanges>;
