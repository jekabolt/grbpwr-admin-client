import { z } from 'zod';
import { shirtWorkspaceIdentity, type ShirtFixture, type ShirtSeam } from './fixture';

export const skippedSeamIdsSchema = z.array(z.string().trim().min(1)).max(2_000)
  .refine((ids) => ids.length === new Set(ids).size, 'Repeated skipped seam');
export const skippedSeamIdsKey = (fixture: ShirtFixture) =>
  'lekalo:shirt-fitting-skips:1:' + shirtWorkspaceIdentity(fixture);

export function readSkippedSeamIds(fixture: ShirtFixture): readonly string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(skippedSeamIdsKey(fixture)) ?? '[]');
    return skippedSeamIdsSchema.parse(stored);
  } catch {
    return [];
  }
}

export function fittingOperationGroup(seams: readonly ShirtSeam[], seam: ShirtSeam) {
  const zip = seam.zipper?.group;
  return zip ? seams.filter(({ zipper }) => zipper?.group === zip) : [seam];
}

export function effectiveSkippedSeams(seams: readonly ShirtSeam[], requested: readonly string[]) {
  const ids = new Set(requested);
  if (!ids.size) return ids;
  const zips = new Set(seams.flatMap(({ id, zipper }) => zipper && ids.has(id) ? [zipper.group] : []));
  return new Set(seams.filter(({ id, zipper }) => ids.has(id) || (zipper && zips.has(zipper.group))).map(({ id }) => id));
}

export function fittingAssembly(fixture: ShirtFixture, skipped: ReadonlySet<string>): ShirtFixture {
  if (!skipped.size) return fixture;
  const seams = fixture.seams.filter(({ id }) => !skipped.has(id));
  const order = new Map(fixture.seams.map(({ id, operationNumber }) => [id, operationNumber]));
  const layerGuides = fixture.layerGuides?.map((guide) => {
    const after = guide.afterSeamId;
    if (!after || !skipped.has(after)) return guide;
    const before = order.get(after);
    const previous = before === undefined ? undefined : seams.reduce<ShirtSeam | undefined>((latest, seam) =>
      seam.operationNumber < before && (!latest || seam.operationNumber > latest.operationNumber) ? seam : latest,
    undefined);
    return { ...guide, afterSeamId: previous?.id };
  });
  const authoredLayers = fixture.authoredLayers?.filter(({ pieceId }) => !skipped.has('layer:' + pieceId));
  return { ...fixture, seams, layerGuides, authoredLayers };
}
