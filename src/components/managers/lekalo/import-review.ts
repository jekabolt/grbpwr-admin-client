import { linkedPartner, type SymmetryLink } from './symmetry';
import { sha256HexSync } from 'lib/features/sha256';
import type { ShirtFixture } from './fixture';
import {
  shirtConstructionFeatures,
  shirtStitchingContour,
  shirtHasUnverifiedStitchContour,
} from './sewing';

// A confirmation is local to the size and actual cutting instructions. A changed
// outline, grain, quantity or fold must be seen again before it counts.
export function importReview(f: ShirtFixture, id: string, links: readonly SymmetryLink[] = []) {
  const partner = linkedPartner(links, id)?.id;
  const piece = f.pieces.find((v) => v.pieceId === id);
  if (!piece) throw Error('Missing piece ' + id);
  const feature = shirtConstructionFeatures(f, id);
  const stitch = shirtStitchingContour(f, id);
  const cut = feature?.seamAllowance?.cut ?? piece.contours[0]!.vertices.map((v) => v.pointMm);
  const { grain, quantity = 1, fold } = feature ?? {};
  const pending =
    f.stitchOnly?.has(id) &&
    !f.confirmedZero?.has(id) &&
    !f.authoredAllowances?.has(id) &&
    !f.authoredFinishes?.has(id);
  const unverified = shirtHasUnverifiedStitchContour(f, id);
  const reason = pending
    ? 'Set the allowance from the stitch line before cutting.'
    : !grain
      ? 'Draw the grainline before confirming.'
      : unverified
        ? 'Review the unverified stitch contour first.'
        : undefined;
  const size = (axis: 'x' | 'y') => {
    const values = cut.map((p) => p[axis]);
    return (Math.max(...values) - Math.min(...values)).toFixed(1);
  };
  const stamp = sha256HexSync(
    new TextEncoder().encode(
      JSON.stringify([
        f.projection.sizeToken,
        id,
        cut,
        stitch,
        grain,
        quantity,
        fold,
        unverified,
        ...(pending || f.confirmedZero?.has(id) ? [pending, !!f.confirmedZero?.has(id)] : []),
        partner,
      ]),
    ),
  );
  return {
    stamp,
    reason,
    description: [
      size('x') + ' × ' + size('y') + ' mm',
      pending
        ? 'Stitch only'
        : f.confirmedZero?.has(id)
          ? 'Zero allowance'
          : stitch
            ? 'Cut + stitch'
            : 'Cut only',
      grain ? 'Grain ' + Math.round(grain.angleDeg) + '°' : 'No grain',
      'Cut ' + quantity,
      partner ? 'Mirror · ' + (f.pieceDisplayNames.get(partner) ?? partner) : 'No mirror',
      fold ? 'On fold' : 'No fold',
    ].join(' · '),
  };
}
