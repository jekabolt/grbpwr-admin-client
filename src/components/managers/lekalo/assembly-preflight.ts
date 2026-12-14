import { AssemblyError, toAssemblyError } from './assembly-error';
import { savedClothFolds } from './cloth-fold';
import { unfoldShirtForFitting } from './cut-on-fold';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtSeam } from './fixture';
import { foldedJoints, seamSpacingMm } from './folded-seam';
import { shirtStitchingContour, shirtUnverifiedStitchPieces } from './sewing';
import { inheritedStitching } from './shirt-m-notch-migration';
import type { ShirtPlacement } from './simulation';

/** The same pairing prepareFashionCraftInput runs for a seam on a sewing path, with its notch fallback. */
function pairSeam(fixture: ShirtFixture, seam: ShirtSeam) {
  const useNotches = useFittingNotches(fixture, seam);
  const stitchOn = seam.stitchOn ?? 'sewing';
  let pattern = pairShirtPatternSeam(fixture, seam, seamSpacingMm, stitchOn, useNotches);
  if (seam.proportional && pattern.status === 'matched' && pattern.pairs.length < 4) {
    const finer = Math.min(seamSpacingMm, Math.max(...pattern.chainMetrics.lengthsM) * 250);
    pattern = pairShirtPatternSeam(fixture, seam, finer, stitchOn, useNotches);
  }
  if (pattern.status === 'ambiguous' && useNotches && pattern.code.startsWith('notch-'))
    pattern = pairShirtPatternSeam(fixture, seam, seamSpacingMm, stitchOn, false);
  return pattern;
}

/** A seam the fitting pairs on its sewing path. Seams it samples by range cannot fail pairing. */
function pairedOnPath(fixture: ShirtFixture, seam: ShirtSeam) {
  const spans = [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])];
  return Boolean(
    inheritedStitching(fixture, seam) ||
      seam.proportional ||
      (seam.notchSections && seam.stitchOn !== 'cut') ||
      seam.stitchOn === 'sewing' ||
      (!seam.stitchOn &&
        spans.some(
          ({ pieceId }) =>
            fixture.allowanceProfiles?.has(pieceId) || shirtStitchingContour(fixture, pieceId),
        )),
  );
}

/**
 * Every seam and stitch-line problem the 3D build would stop on, all at once.
 * The build itself throws at the first one; this runs the same checks per seam.
 */
export function seamPreflight(assembly: ShirtFixture): AssemblyError[] {
  const problems: AssemblyError[] = [];
  let fixture: ShirtFixture;
  try {
    fixture = unfoldShirtForFitting(assembly);
  } catch (error) {
    return [toAssemblyError(error)];
  }
  const unverified = new Set(
    fixture.seams
      .filter(({ stitchOn }) => stitchOn !== 'cut')
      .flatMap((seam) => shirtUnverifiedStitchPieces(fixture, seam)),
  );
  for (const pieceId of unverified) {
    const name = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
    problems.push(
      new AssemblyError(
        'seam',
        `Verify the stitch line for ${name} before fitting. The DXF stitch contour is ambiguous or incomplete.`,
        { target: { pieceId, pieceIds: [pieceId] } },
      ),
    );
  }
  let joined: ReadonlySet<string> = new Set();
  try {
    joined = new Set(foldedJoints(fixture, savedClothFolds(fixture), seamSpacingMm).keys());
  } catch {
    // The build reports a broken fold join itself; the per-seam pairing below still runs.
  }
  for (const seam of fixture.seams) {
    if (joined.has(seam.id) || !pairedOnPath(fixture, seam)) continue;
    const target = { seamId: seam.id };
    try {
      const pattern = pairSeam(fixture, seam);
      if (pattern.status === 'ambiguous')
        problems.push(
          new AssemblyError('seam', `${seam.name}. ${pattern.message}`, {
            code: pattern.code,
            target,
          }),
        );
    } catch (error) {
      const typed = toAssemblyError(error);
      problems.push(
        new AssemblyError(typed.kind, `${seam.name}. ${typed.message}`, {
          code: typed.code,
          target,
          fixes: typed.kind === 'seam' ? undefined : typed.fixes,
          cause: error,
        }),
      );
    }
  }
  return problems;
}

const finite = (value: unknown): boolean =>
  typeof value === 'number'
    ? Number.isFinite(value)
    : Array.isArray(value)
      ? value.every(finite)
      : true;

/** Pieces the build cannot place: no placement, or a placement with a non-finite number. */
export function placementPreflight(
  assembly: Pick<ShirtFixture, 'pieces'>,
  placements: readonly ShirtPlacement[],
): AssemblyError[] {
  const byPiece = new Map(placements.map((placement) => [placement.pieceId, placement]));
  return assembly.pieces.flatMap(({ pieceId }): AssemblyError[] => {
    const placed = byPiece.get(pieceId);
    const target = { pieceId, pieceIds: [pieceId] };
    if (!placed)
      return [
        new AssemblyError('placement', `Missing placement for ${pieceId}.`, {
          target,
          fixes: ['reset-layout'],
        }),
      ];
    if (!Object.values(placed).every(finite))
      return [
        new AssemblyError('placement', `Non-finite placement for ${pieceId}.`, {
          target,
          fixes: ['reset-layout'],
        }),
      ];
    return [];
  });
}
