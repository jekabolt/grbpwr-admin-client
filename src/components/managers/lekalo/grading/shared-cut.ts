import type { PieceSizeSpec, PieceSpec, PtMm } from 'lib/pattern-import/types';
import { sameDxfRankOutline } from 'lib/pattern-import/pieces/gfit/silent';
import { bboxOf, polylineLength } from 'lib/pattern-import/write/geom';
import { sha256HexSync } from 'lib/features/sha256';

export type SharedCut = { pieceId: string; peer: string; size: string; proof: string };

// Rank equality concerns production geometry, not the table placement. The
// sewing line and all construction marks must agree in the CUT's frame.
function drawing(s: PieceSizeSpec) {
  const box = bboxOf(s.cut);
  const mm = (v: number) => Math.round(v * 1000000);
  const at = (p: PtMm) => [mm(p.x - box.minX), mm(p.y - box.minY)];
  const line = (l: PieceSizeSpec['grain'] | PieceSizeSpec['fold']) => l && [at(l.a), at(l.b)];
  return JSON.stringify({
    stitch: s.seam && atPointOfBox(s.seam),
    grain: line(s.grain),
    fold: line(s.fold),
    notches: s.notches.map((n) => [at(n.at), n.seg.map(at), n.depthMm, n.chord, n.authoredGroup]),
    drills: s.drills.map((d) => [at(d.at), d.form, d.sizeMm]),
    internal: s.internal.map((l) => [
      l.pts.map(at),
      l.closed,
      l.label,
      l.authoredQuadratic?.map(at),
      l.authoredTurnAllowance,
    ]),
    points: s.pointMarks,
    notes: s.textMarks,
  });
  function atPointOfBox(points: PtMm[]) {
    const { minX: x, minY: y } = bboxOf(points);
    return at({ x, y });
  }
}

export function sharedCutReview(
  piece: PieceSpec,
  peer: string,
  size: string,
): { proof?: string; reason?: string; changeMm?: number } {
  const a = piece.sizes.find((s) => s.sizeToken === peer);
  const b = piece.sizes.find((s) => s.sizeToken === size);
  if (!a || !b || b.rank !== a.rank + 1 || !a.cut.length || !b.cut.length)
    return { reason: 'Check the size order' };
  if (!sameDxfRankOutline(a.cut, b.cut)) {
    const changeMm = polylineLength(b.cut, true) - polylineLength(a.cut, true);
    return {
      changeMm,
      reason:
        Math.abs(changeMm) < 0.005
          ? 'Same length, different shape'
          : size + ' cut ' + (changeMm > 0 ? '+' : '') + changeMm.toFixed(2) + ' mm vs ' + peer,
    };
  }
  if (!a.seam?.length || !b.seam?.length || !sameDxfRankOutline(a.seam, b.seam))
    return { reason: 'Check stitch lines' };
  if (
    [a, b].some(
      (s) =>
        s.pendingCut ||
        s.cutLoops?.length ||
        s.seamUnverified ||
        s.authoredOutlineCorner ||
        s.authoredAllowanceCorner,
    ) ||
    drawing(a) !== drawing(b)
  )
    return { reason: 'Check marks and construction' };
  // An old approval cannot follow a new outline, another piece or another
  // adjacent pair. The archive stores only the fingerprint on the grade sheet.
  const signature = JSON.stringify([
    piece.sourceIdentity ?? piece.identity,
    peer,
    size,
    a.cut,
    b.cut,
    a.seam,
    b.seam,
    drawing(a),
  ]);
  return { proof: sha256HexSync(new TextEncoder().encode(signature)) };
}
