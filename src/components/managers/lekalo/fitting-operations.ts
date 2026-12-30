import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { seamChains } from './seam-chain';
import { sheetStitches } from './sheet-plies';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtSeam,
  type ShirtWorkspaceRef,
} from './fixture';

export const skippedSeamIdsSchema = z
  .array(z.string().trim().min(1))
  .max(2_000)
  .refine((ids) => ids.length === new Set(ids).size, 'Repeated skipped seam');
export const skippedSeamIdsKey = (fixture: ShirtWorkspaceRef) =>
  'lekalo:shirt-fitting-skips:1:' + shirtWorkspaceIdentity(fixture);

export function readSkippedSeamIds(fixture: ShirtFixture): readonly string[] {
  try {
    const stored = wsLocal.getItem(skippedSeamIdsKey(fixture));
    if (stored !== null) return skippedSeamIdsSchema.parse(JSON.parse(stored));
  } catch {
    /* No usable local edit. Start with the owner's review list. */
  }
  return fixture.sheetLayers?.card?.seams.filter((r) => r.review).map((r) => r.seam_key) ?? [];
}

export function fittingOperationGroup(seams: readonly ShirtSeam[], seam: ShirtSeam) {
  const zip = seam.zipper?.group;
  return zip ? seams.filter(({ zipper }) => zipper?.group === zip) : [seam];
}

export function effectiveSkippedSeams(seams: readonly ShirtSeam[], requested: readonly string[]) {
  const ids = new Set(requested);
  if (!ids.size) return ids;
  const zips = new Set(
    seams.flatMap(({ id, zipper }) => (zipper && ids.has(id) ? [zipper.group] : [])),
  );
  return new Set(
    seams
      .filter(({ id, zipper }) => ids.has(id) || (zipper && zips.has(zipper.group)))
      .map(({ id }) => id),
  );
}

export function fittingAssembly(fixture: ShirtFixture, skipped: ReadonlySet<string>): ShirtFixture {
  const support = new Set(
    [...(fixture.patternSlots ?? [])]
      .filter(([, slot]) => slot === PURPOSE.interfacing)
      .map(([id]) => id),
  );
  const omitted = fixture.authoredPatternMarks?.filter((m) => m.skipFitting) ?? [];
  const keep = fixture.pieces.some(
    (p) => !support.has(p.pieceId) && !omitted.some((m) => m.pieceId === p.pieceId),
  );
  // A later fabric change can turn the only included panel into interfacing.
  // Never create a fit with no cloth. Preserve the editable marks for recovery.
  if (keep) for (const mark of omitted) support.add(mark.pieceId);
  if (support.size) {
    const pieces = fixture.pieces.filter((p) => !support.has(p.pieceId));
    const active = <T>(map: ReadonlyMap<string, T> | undefined) =>
      map && new Map([...map].filter(([id]) => !support.has(id)));
    const excluded = new Set(skipped);
    for (const seam of fixture.seams) {
      if (
        seamChains(seam)
          .flat()
          .some((s) => support.has(s.pieceId))
      )
        excluded.add(seam.id);
    }
    // Keep the original operation numbers until after the guides have
    // been moved back to the last surviving stitch.
    skipped = new Set([...excluded, ...effectiveSkippedSeams(fixture.seams, [...excluded])]);
    const holds = Object.entries(fixture.pieceHolds ?? {}).filter(([id]) => !support.has(id));
    fixture = {
      ...fixture,
      pieces,
      projection: { ...fixture.projection, pieces },
      tableProjection: {
        ...fixture.tableProjection,
        pieces: fixture.tableProjection.pieces.filter((p) => !support.has(p.pieceId)),
      },
      authoredFinishes: active(fixture.authoredFinishes),
      authoredAllowances: active(fixture.authoredAllowances),
      authoredDartCuts: active(fixture.authoredDartCuts),
      authoredHems: active(fixture.authoredHems),
      authoredHemShells: active(fixture.authoredHemShells),
      authoredEdgeStitches: active(fixture.authoredEdgeStitches),
      meshByPiece: active(fixture.meshByPiece),
      pieceHolds: holds.length ? Object.fromEntries(holds) : undefined,
      authoredPins: fixture.authoredPins?.filter((p) => !support.has(p.pieceId)),
      authoredFasteners: fixture.authoredFasteners?.filter(
        (p) => !support.has(p.a.pieceId) && !support.has(p.b.pieceId),
      ),
      authoredTopstitches: fixture.authoredTopstitches?.filter((p) => !support.has(p.pieceId)),
      authoredDarts: fixture.authoredDarts?.filter((p) => !support.has(p.dart.pieceId)),
      authoredElastic: fixture.authoredElastic?.filter((p) => !support.has(p.operation.pieceId)),
      layerByPiece: active(fixture.layerByPiece),
      fabricByPiece: active(fixture.fabricByPiece),
      authoredInterfacings: active(fixture.authoredInterfacings),
      authoredPatternMarks: fixture.authoredPatternMarks?.filter(
        (m) =>
          !support.has(m.pieceId) &&
          (!m.clothFold?.innerLayer || !support.has(m.clothFold.innerLayer.pieceId)) &&
          (!m.iron || !support.has(m.iron.lower.pieceId)),
      ),
      layerPresses: fixture.layerPresses?.filter(
        (p) => !support.has(p.upper.pieceId) && !support.has(p.lower.pieceId),
      ),
      layerGuides: fixture.layerGuides?.filter(
        (g) => !support.has(g.a.pieceId) && !support.has(g.b.pieceId),
      ),
      authoredLayers: fixture.authoredLayers?.filter(
        (l) => !support.has(l.pieceId) && !support.has(l.sourceId),
      ),
    };
  }
  if (!skipped.size) {
    if (!fixture.sheetLayers) return fixture;
    const active = sheetStitches(fixture, fixture.seams);
    return active.length === fixture.seams.length &&
      active.every((seam, i) => seam === fixture.seams[i])
      ? fixture
      : { ...fixture, seams: active };
  }
  const seams = fixture.seams.filter(({ id }) => !skipped.has(id));
  const order = new Map(fixture.seams.map(({ id, operationNumber }) => [id, operationNumber]));
  const layerGuides = fixture.layerGuides?.map((guide) => {
    const after = guide.afterSeamId;
    if (!after || !skipped.has(after)) return guide;
    const before = order.get(after);
    const previous =
      before === undefined
        ? undefined
        : seams.reduce<ShirtSeam | undefined>(
            (latest, seam) =>
              seam.operationNumber < before &&
              (!latest || seam.operationNumber > latest.operationNumber)
                ? seam
                : latest,
            undefined,
          );
    return { ...guide, afterSeamId: previous?.id };
  });
  const authoredLayers = fixture.authoredLayers?.filter(
    ({ pieceId }) => !skipped.has('layer:' + pieceId),
  );
  const authoredElastic = fixture.authoredElastic?.filter(
    ({ operation: { target } }) => target.type !== 'seam' || !skipped.has(target.seamKey),
  );
  return {
    ...fixture,
    seams: fixture.sheetLayers ? sheetStitches(fixture, seams) : seams,
    layerGuides,
    authoredLayers,
    authoredElastic,
  };
}
