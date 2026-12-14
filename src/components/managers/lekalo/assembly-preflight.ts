import { AssemblyError, listedAssemblyProblem, toAssemblyError } from './assembly-error';
import { savedClothFolds } from './cloth-fold';
import { unfoldShirtForFitting } from './cut-on-fold';
import { fallenPiecesError } from './fallen-pieces';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtSeam } from './fixture';
import { foldedJoints, seamSpacingMm } from './folded-seam';
import { seamChains } from './seam-chain';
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

/**
 * Pieces the 3D build attaches to nothing and holds nowhere, so they fall off the mannequin.
 * Run on the fitting assembly: skipped seams and held-out or interfacing pieces are already gone.
 *
 * A piece counts as attached when any stitch the build makes reaches another piece: a seam span
 * (tails and fold-joined seams included), a layer join or layer tack, a fastener, lacing, an iron
 * press or a two-ply fold. A seam from a piece to itself (a sleeve tube) also counts, as does a pin
 * or a frozen hold on the piece. A group sewn only to itself is not listed: a second garment in the
 * project or a closed tube stays on the body, and the build gives no way to tell that apart.
 */
export function loosePiecePreflight(assembly: ShirtFixture): AssemblyError[] {
  let fixture: ShirtFixture;
  try {
    fixture = unfoldShirtForFitting(assembly);
  } catch {
    // seamPreflight reports the unfold itself; the pieces keep their ids either way.
    fixture = assembly;
  }
  const present = new Set(fixture.pieces.map(({ pieceId }) => pieceId));
  const held = new Set<string>();
  const join = (...pieceIds: readonly (string | undefined)[]) => {
    const ids = pieceIds.filter((id): id is string => id !== undefined && present.has(id));
    if (ids.length > 1) for (const id of ids) held.add(id);
  };
  for (const seam of fixture.seams) {
    const ids = seamChains(seam)
      .flat()
      .map(({ pieceId }) => pieceId);
    if (new Set(ids).size === 1) held.add(ids[0]!);
    else join(...ids);
  }
  for (const { a, b } of fixture.layerGuides ?? []) join(a.pieceId, b.pieceId);
  for (const { pieceId, sourceId } of fixture.authoredLayers ?? []) join(pieceId, sourceId);
  for (const { a, b } of fixture.authoredFasteners ?? []) join(a.pieceId, b.pieceId);
  for (const { upper, lower } of fixture.layerPresses ?? []) join(upper.pieceId, lower.pieceId);
  for (const { pieceId, lacing, clothFold } of fixture.authoredPatternMarks ?? []) {
    if (lacing) join(lacing.a.pieceId, lacing.b.pieceId);
    if (clothFold?.innerLayer) join(pieceId, clothFold.innerLayer.pieceId);
  }
  for (const { pieceId } of fixture.authoredPins ?? []) held.add(pieceId);
  for (const [pieceId, hold] of Object.entries(fixture.pieceHolds ?? {}))
    if (hold.frozen) held.add(pieceId);
  return fixture.pieces
    .filter(({ pieceId }) => !held.has(pieceId))
    .map(({ pieceId }) => {
      const name = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
      return new AssemblyError(
        'placement',
        `${name} is not sewn to the garment and will fall off the mannequin.`,
        { target: { pieceId, pieceIds: [pieceId] }, what: 'not sewn', fixes: ['hold-out'] },
      );
    });
}

/**
 * The Play failure as the checklist still has to list it: «fell off» without the pieces a
 * not-sewn row already names, or nothing when every piece is listed.
 */
export function unlistedPlayFailure(
  problems: readonly AssemblyError[],
  failure: AssemblyError,
  name?: (pieceId: string) => string,
): AssemblyError | undefined {
  if (listedAssemblyProblem(problems, failure)) return;
  const pieceIds = failure.target?.pieceIds;
  if (failure.what !== 'fell off' || !pieceIds?.length) return failure;
  const loose = new Set(
    problems.flatMap(({ kind, what, target }) =>
      kind === 'placement' && what === 'not sewn' ? target?.pieceIds ?? [] : [],
    ),
  );
  const rest = pieceIds.filter((pieceId) => !loose.has(pieceId));
  if (!rest.length) return;
  return rest.length === pieceIds.length ? failure : fallenPiecesError(rest, name);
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
