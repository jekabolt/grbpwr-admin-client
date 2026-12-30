import type { ShirtFixture } from './fixture';
import {
  applyShirtCustomSeams,
  resolveSide,
  seamSpansOverlap,
  shirtStitchingContour,
  type ShirtCustomSeam,
  type ShirtSeamSpan,
} from './sewing';

// A filename or a matching seam length is insufficient. Verify both material
// stations and both contours, and keep the destination card's own keys.
export function reuseSeams(
  source: ShirtFixture,
  archived: readonly ShirtCustomSeam[],
  target: ShirtFixture,
  existing: readonly ShirtCustomSeam[],
) {
  if (source.projection.sizeToken !== target.projection.sizeToken)
    throw Error('Choose a project in size ' + target.projection.sizeToken + '.');
  const confirmed = archived.filter((s) => s.constructionRole);
  if (!confirmed.length) throw Error('No confirmed seam roles in this project.');
  const shape = (f: ShirtFixture, id: string) => {
    const p = f.pieces.find((v) => v.pieceId === id);
    if (!p) throw Error(id + ' · missing piece. Select the matching edges manually.');
    return JSON.stringify([
      p.contours.map((c) => c.vertices.map((v) => [v.vertexId, v.pointMm.x, v.pointMm.y])),
      shirtStitchingContour(f, id)?.map((p) => [p.x, p.y]),
    ]);
  };
  const spans = (s: ShirtCustomSeam) => [s.a, ...(s.aTail ?? []), s.b, ...(s.bTail ?? [])];
  const key = (span: ShirtSeamSpan) => [
    span.pieceId,
    span.from,
    span.to,
    !!span.crossesOrigin,
    !!span.walkBackward,
    span.trim,
  ];
  const pair = (s: ShirtCustomSeam) =>
    JSON.stringify([s.stitchOn ?? 'sewing', s.direction, s.aTail?.length ?? 0, spans(s).map(key)]);
  const checked = new Set<string>();
  const result = [...existing];
  for (const row of confirmed) {
    for (const { pieceId } of spans(row)) {
      if (checked.has(pieceId)) continue;
      if (shape(source, pieceId) !== shape(target, pieceId))
        throw Error(pieceId + ' · geometry changed. Select the matching edges manually.');
      checked.add(pieceId);
    }
    const matches = result.filter((s) => pair(s) === pair(row));
    const previous = matches[0];
    if (
      matches.length > 1 ||
      (previous?.constructionRole && previous.constructionRole !== row.constructionRole) ||
      result.some((s) => s.id === row.id && s !== previous)
    )
      throw Error(row.name + ' · conflicting binding. Check both edges manually.');
    if (previous) {
      result[result.indexOf(previous)] = { ...previous, constructionRole: row.constructionRole };
      continue;
    }
    const used = result.flatMap(spans).map((span) => resolveSide(target, span));
    const incoming = spans(row).map((span) => resolveSide(target, span));
    if (incoming.some((span) => used.some((other) => seamSpansOverlap(span, other))))
      throw Error(
        row.name + ' · an edge already belongs to a different seam. Check the pairing manually.',
      );
    if (row.zipper || row.symmetryPeer || row.replaceBaseSpans)
      throw Error(row.name + ' · open the original ZIP to keep the linked construction.');
    const {
      id,
      name,
      direction,
      a,
      b,
      aTail,
      bTail,
      stitchOn,
      constructionRole,
      plannedRatio,
      notchSections,
      sectionEase,
      proportional,
      preserveBaseGeometry,
    } = row;
    result.push({
      id,
      name,
      direction,
      a,
      b,
      aTail,
      bTail,
      stitchOn,
      constructionRole,
      plannedRatio,
      notchSections,
      sectionEase,
      proportional,
      preserveBaseGeometry,
    });
  }
  applyShirtCustomSeams(target, result);
  return result;
}
