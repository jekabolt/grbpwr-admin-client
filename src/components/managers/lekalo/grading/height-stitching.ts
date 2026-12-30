import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSeam, ShirtSide } from '../fixture';
import { resolveSide, seamSpanFromSide, shirtGeneratedCut } from '../sewing';
import { patternImportDxfPhaseECadTablePieceKeyV1 as pieceKey } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { registeredAllowanceSource } from './allowance-registration';
import { resolveAllowance } from './allowance-rule';
import { sameGradeOutline } from './document';
import { matchAssemblyRing } from './rul';
import { reviewNotches } from './seam-notches';
import type { PieceGrading } from './operations';

// Transfer only whole spans with two explicit end stations. An inserted DXF
// subdivision can be skipped inside a span if it is on its original chord.
function heightSide(model: PieceGrading, size: string, side: ShirtSide) {
  const { fixture, sheet } = model;
  const id = side.pieceId;
  const base = fixture.projection.sizeToken;
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  const primary = model.rings.get(base);
  const ring = model.rings.get(size);
  const row = sheet.rows.find((r) => r.size === size);
  const art = fixture.gradeArtwork?.get(id)?.get(size);
  if (
    !piece?.nativeIndices ||
    !primary ||
    !ring ||
    !row?.allowance ||
    !art?.sewing ||
    !art.features ||
    art.darts?.length ||
    art.features.fold ||
    shirtGeneratedCut(fixture, id) ||
    fixture.finishingCuts?.has(id) ||
    fixture.tableProjection.pieces
      .find((p) => p.pieceId === id)
      ?.contours.some((c) => c.role === 'hole') ||
    side.fitSewingSamples ||
    side.trim ||
    side.contourId !== piece.contours[0].contourId ||
    !sheet.heightGrid?.cells.some((c) => c.key === size) ||
    model.stale.has(size) ||
    model.stale.has(base)
  )
    return;
  const verified = registeredAllowanceSource(model, size);
  if (!verified?.cell) return;
  const { sewing, stations } = resolveAllowance(row.allowance, ring.outline);
  if (!sameGradeOutline(sewing, art.sewing)) return;
  const notches = art.features.notches;
  const marks = row.allowance.notchCuts;
  if (
    !row.heightArtwork?.boundNotches ||
    !notches.length ||
    notches.length !== marks?.length ||
    stations?.length !== notches.length ||
    notches.some(
      (n, i) =>
        !n.seamSourceAt || dist(n.at, marks[i]) > 1e-6 || dist(n.seamSourceAt, stations[i]) > 1e-6,
    )
  )
    return;
  const original = resolveSide(fixture, seamSpanFromSide(side));
  if (
    !sameGradeOutline(original.samples, side.samples) ||
    Math.abs(original.lengthMm - side.lengthMm) > 1e-6 ||
    original.vertexIds.length !== side.vertexIds.length ||
    original.vertexIds.some((key, i) => key !== side.vertexIds[i])
  )
    return;
  const source = piece.contours[0].vertices;
  if (
    !sameGradeOutline(
      primary.outline,
      source.map((v) => v.pointMm),
    )
  )
    return;
  const native = source
    .filter((_, i) => Number.isInteger(piece.nativeIndices![i]))
    .map((v) => v.pointMm);
  const indices = matchAssemblyRing(native, primary.outline, piece.nativeIndices);
  if (!indices || indices.length !== verified.imported.anchors.length) return;
  const links = new Map<string, number>();
  const ordinalByKey = new Map(ring.vertices.map((key, i) => [key, i]));
  for (const anchor of verified.imported.anchors) {
    const link = anchor.links.find((l) => l.size === base);
    const current = ring.bindings.get(anchor.id);
    const index = current === undefined ? undefined : ordinalByKey.get(current);
    if (
      !link?.vertexId ||
      !link.ruleId ||
      primary.bindings.get(anchor.id) !== link.vertexId ||
      source[link.index]?.vertexId !== link.vertexId ||
      dist(link.at, source[link.index].pointMm) > 1e-6 ||
      index === undefined ||
      links.has(link.vertexId)
    )
      return;
    links.set(link.vertexId, index);
  }
  const slots = indices.map((i) => links.get(source[i].vertexId));
  if (
    slots.includes(undefined) ||
    new Set(slots).size !== slots.length ||
    slots.filter((k, i) => k! <= slots.at(i - 1)!).length !== 1
  )
    return;
  const from = links.get(side.vertexIds[0]),
    to = links.get(side.vertexIds.at(-1)!);
  if (from === undefined || to === undefined || from === to) return;
  let total = 0;
  const vertices = ring.outline.map((pointMm, ordinal) => {
    const vertex = { pointMm, ordinal, vertexId: ring.vertices[ordinal], normalizedArc: total };
    total += dist(pointMm, ring.outline[(ordinal + 1) % ring.outline.length]);
    return vertex;
  });
  for (const v of vertices) v.normalizedArc /= total;
  const cut = { ...piece.contours[0], vertices };
  return {
    piece: { ...piece, contours: [cut], nativeIndices: vertices.map((v) => v.ordinal), total },
    key: pieceKey(id, piece.pieceLineKey),
    features: {
      ...art.features,
      seamAllowance: { cut: ring.outline, sewing: art.sewing, cutPathId: 1, sewingPathId: 14 },
    },
    span: {
      pieceId: id,
      from: vertices[from].vertexId,
      to: vertices[to].vertexId,
      crossesOrigin: to < from,
      walkBackward: side.walkBackward,
    },
  };
}

// A read-only pair for 2D inspection. No fitting, production targets, manual
// matches or adjoining operations are inherited from the project size.
export function heightStitching(
  fixture: ShirtFixture,
  parts: Map<string, PieceGrading>,
  size: string,
  seam: ShirtSeam,
) {
  if (
    parts.size !== 2 ||
    seam.sideA.pieceId === seam.sideB.pieceId ||
    seam.sideATail?.length ||
    seam.sideBTail?.length ||
    seam.stitchOn === 'cut' ||
    seam.foldReflection ||
    seam.foldPly ||
    seam.foldPlyOf ||
    seam.intervalOf ||
    seam.joinedPlyOf ||
    seam.notchPlan ||
    !seam.notchSections ||
    seam.proportional ||
    seam.sectionEase?.length ||
    seam.plannedRatio !== undefined ||
    seam.equalLength ||
    seam.zipper ||
    fixture.sheetLayers?.card ||
    fixture.gradeSeamMatches?.some((m) => m.seam === seam.id && m.size === size)
  )
    return;
  const a = heightSide(parts.get(seam.sideA.pieceId)!, size, seam.sideA);
  const b = heightSide(parts.get(seam.sideB.pieceId)!, size, seam.sideB);
  if (!a || !b) return;
  const pieces = [a.piece, b.piece];
  const target: ShirtFixture = {
    ...fixture,
    projection: { ...fixture.projection, sizeToken: size, pieces },
    tableProjection: { ...fixture.tableProjection, sizeToken: size, pieces },
    pieces,
    seams: [],
    pieceFeatures: new Map([
      [a.key, a.features],
      [b.key, b.features],
    ]),
    gradingOrigin: undefined,
    gradeSeamMatches: undefined,
    gradeSource: undefined,
    authoredDarts: undefined,
    authoredDartCuts: undefined,
    authoredHems: undefined,
    authoredHemShells: undefined,
    authoredAllowances: undefined,
    authoredFinishes: undefined,
    authoredPatternMarks: undefined,
    finishingCuts: undefined,
    allowanceProfiles: undefined,
    sheetLayers: undefined,
  };
  const operation = {
    ...seam,
    sideA: resolveSide(target, a.span),
    sideB: resolveSide(target, b.span),
  };
  return reviewNotches(fixture, { ...target, seams: [operation] }, operation, parts, size);
}
