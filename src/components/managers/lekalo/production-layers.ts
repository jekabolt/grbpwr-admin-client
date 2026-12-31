import { bindStitchNotch } from './seam-allowance';
import type { ShirtFixture } from './fixture';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { zipperFoldConstruction } from './zipper-fold';
export function productionLayers(
  fixture: ShirtFixture,
  piece: ShirtFixture['tableProjection']['pieces'][number],
) {
  const outline = piece.contours
    .find(({ role }) => role === 'cut-boundary')!
    .vertices.map(({ pointMm }) => pointMm);
  const nativeSewing =
    piece.contours
      .find(({ role }) => role === 'sewing-boundary')
      ?.vertices.map(({ pointMm }) => pointMm) ?? null;
  const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  const features = fixture.pieceFeatures.get(key);
  const inset = fixture.stitchInsets?.get(piece.pieceId);
  const allowanceMm = fixture.authoredAllowances?.get(piece.pieceId) ?? inset;
  const hasAuthoredCut = Boolean(
    fixture.authoredAllowances?.has(piece.pieceId) || fixture.authoredFinishes?.has(piece.pieceId),
  );
  const finishCut =
    fixture.authoredDartCuts?.get(piece.pieceId) ?? fixture.finishingCuts?.get(piece.pieceId);
  const baseCut = finishCut
    ? [...finishCut]
    : hasAuthoredCut && features?.seamAllowance
      ? [...features.seamAllowance.cut]
      : outline;
  const construction = zipperFoldConstruction(fixture, piece.pieceId, baseCut);
  const cut = [...construction.outline];
  const confirmed = fixture.confirmedZero?.has(piece.pieceId);
  const pendingCut = fixture.stitchOnly?.has(piece.pieceId) && !hasAuthoredCut && !confirmed;
  const seam =
    confirmed && !hasAuthoredCut
      ? cut
      : finishCut || construction.outline !== baseCut || hasAuthoredCut || inset
        ? [...(features?.seamAllowance?.sewing ?? nativeSewing ?? outline)]
        : nativeSewing;
  const resolved =
    features && seam && (finishCut || construction.outline !== baseCut)
      ? { ...features, notches: features.notches.map((n) => bindStitchNotch(n, seam, cut)) }
      : features;
  return { cut, seam, features: resolved, allowanceMm, construction, pendingCut };
}
