import { allowancePressSchema, sectionEaseSchema, type AllowancePress, type SectionEase } from './seam-pressing';
import { seamWalkRange, trimSeamSamples, type SeamEndTrim } from './seam-span';
import { zipperSchema, type Zipper } from './zipper';
import { seamFinishSchema, type SeamFinish } from './seam-finish';
import { mapCutSpanToSewing } from './authored-yoke';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtSeam,
  type ShirtSide,
} from './fixture';
import { seamChains } from './seam-chain';
import assembly from './assembly.json';
import { measuredYokeSeam } from './seam-course-measurements';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';

export type ShirtSeamSpan = Readonly<{
  pieceId: string;
  from: string;
  to: string;
  crossesOrigin?: boolean;
  trim?: SeamEndTrim;
  walkBackward?: true;
}>;
export type ShirtCustomSeam = Readonly<{
  id: string;
  name: string;
  operationNumber?: number;
  techCardSeamKey?: string;
  techCardOperationNumber?: number;
  techCardOperationHistoryKey?: string;
  direction: 'same' | 'reversed';
  stitchOn?: 'sewing' | 'cut';
  notchSections?: true;
  proportional?: true;
  skipFoldMirror?: true;
  a: ShirtSeamSpan;
  b: ShirtSeamSpan;
  aTail?: readonly ShirtSeamSpan[];
  bTail?: readonly ShirtSeamSpan[];
  preserveBaseGeometry?: true;
  replaceBaseSpans?: true;
  symmetryPeer?: string;
  plannedRatio?: number;
  equalLength?: true;
  finish?: SeamFinish;
  zipper?: Zipper;
  pressFlat?: true;
  allowancePress?: AllowancePress;
  sectionEase?: SectionEase;
}>;

export const shirtSeamStorageKey = (fixture: ShirtFixture) =>
  `lekalo:shirt-seams:1:${shirtWorkspaceIdentity(fixture)}`;

export function shirtConstructionFeatures(fixture: ShirtFixture, pieceId: string) {
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
  return (
    piece &&
    fixture.pieceFeatures.get(patternImportDxfPhaseECadTablePieceKeyV1(pieceId, piece.pieceLineKey))
  );
}

export function shirtStitchingContour(fixture: ShirtFixture, pieceId: string) {
  const allowance = shirtConstructionFeatures(fixture, pieceId)?.seamAllowance;
  if (allowance) return allowance.sewing;
  const contour = fixture.tableProjection.pieces
    .find((piece) => piece.pieceId === pieceId)
    ?.contours.find(({ role, closed }) => role === 'sewing-boundary' && closed);
  if (contour && contour.vertices.length >= 3)
    return contour.vertices.map(({ pointMm }) => pointMm);
}

export function shirtHasUnverifiedStitchContour(fixture: ShirtFixture, pieceId: string) {
  return fixture.unverifiedStitchContours.has(pieceId) &&
    !fixture.allowanceProfiles?.has(pieceId) && !shirtStitchingContour(fixture, pieceId);
}

export function shirtUnverifiedStitchPieces(fixture: ShirtFixture, seam: ShirtSeam) {
  if (!fixture.unverifiedStitchContours.size) return [];
  return [...new Set(seamChains(seam).flat().map(({ pieceId }) => pieceId))]
    .filter((pieceId) => shirtHasUnverifiedStitchContour(fixture, pieceId));
}

export function shirtGeneratedCut(fixture: ShirtFixture, pieceId: string) {
  const dartCut = fixture.authoredDartCuts?.get(pieceId);
  if (dartCut) return dartCut;
  const generated =
    fixture.authoredAllowances?.has(pieceId) || fixture.authoredFinishes?.has(pieceId);
  if (fixture.authoredHems?.has(pieceId)) return fixture.authoredHemShells?.get(pieceId);
  return generated ? shirtConstructionFeatures(fixture, pieceId)?.seamAllowance?.cut : undefined;
}

export function proportionalSewingContour(
  fixture: ShirtFixture, pieceId: string, stitchOn: 'sewing' | 'cut',
) {
  const sewing = stitchOn === 'sewing' ? shirtStitchingContour(fixture, pieceId) : undefined;
  return sewing ?? shirtGeneratedCut(fixture, pieceId);
}

export function seamSpanFromSide(side: ShirtSide): ShirtSeamSpan {
  return {
    pieceId: side.pieceId,
    from: side.vertexIds[0]!,
    to: side.vertexIds.at(-1)!,
    crossesOrigin: side.crossesOrigin || side.range[1] >= 1,
    trim: side.trim,
    walkBackward: side.walkBackward,
  };
}

export function resolveSide(fixture: ShirtFixture, span: ShirtSeamSpan): ShirtSide {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === span.pieceId);
  if (!piece) throw new Error('Choose a pattern piece for each side.');
  const contour = piece.contours[0];
  const a = contour.vertices.findIndex(({ vertexId }) => vertexId === span.from);
  const b = contour.vertices.findIndex(({ vertexId }) => vertexId === span.to);
  if (a < 0 || b < 0 || a === b) throw new Error('Choose two different points along the cut edge.');
  const first = span.crossesOrigin ? Math.max(a, b) : Math.min(a, b);
  const last = span.crossesOrigin ? Math.min(a, b) : Math.max(a, b);
  const vertices = span.crossesOrigin
    ? [...contour.vertices.slice(first), ...contour.vertices.slice(0, last + 1)]
    : contour.vertices.slice(first, last + 1);
  if (span.trim && (span.trim.length !== 2 ||
      span.trim.some((fraction) => !Number.isFinite(fraction) || fraction < 0 || fraction >= 1)))
    throw new Error('Invalid seam endpoints.');
  const [start, end] = seamWalkRange(contour.vertices, first, vertices.length - 1, span.trim);
  const lengthMm = (end - start) * piece.total;
  if (lengthMm < 1) throw new Error('Pick an edge span of at least one millimetre.');
  return {
    pieceId: piece.pieceId,
    contourId: contour.contourId,
    range: [start, end],
    lengthMm,
    vertexIds: vertices.map(({ vertexId }) => vertexId),
    samples: trimSeamSamples(vertices.map(({ pointMm }) => pointMm), span.trim),
    trim: span.trim,
    crossesOrigin: span.trim && span.crossesOrigin ? true : undefined,
    walkBackward: span.walkBackward,
  };
}

export function previewShirtStitchingSide(
  fixture: ShirtFixture,
  side: ShirtSide,
  stitchOn: 'sewing' | 'cut' = 'cut',
  proportional?: true,
): ShirtSide | undefined {
  const sewingContour =
    proportional ? proportionalSewingContour(fixture, side.pieceId, stitchOn) : stitchOn === 'sewing'
      ? shirtStitchingContour(fixture, side.pieceId)
      : shirtGeneratedCut(fixture, side.pieceId);
  if (!sewingContour) return side;
  try {
    const path = mapCutSpanToSewing({ cutStations: side.samples, sewingContour });
    return { ...side, samples: path.sewingPath, lengthMm: path.lengthMm };
  } catch {
    return;
  }
}

function resolveShirtSeamReview(fixture: ShirtFixture, seam: ShirtSeam, sewingContourOnly = false) {
  const [a, b] = seamChains(seam);
  let measurable = true;
  const proportional = sewingContourOnly ? undefined : seam.proportional;
  const stitchOn = proportional ? seam.stitchOn ?? 'sewing' : 'sewing';
  const onSewingLine = (side: ShirtSide) => {
    const mapped = previewShirtStitchingSide(fixture, side, stitchOn, proportional);
    if (!mapped) measurable = false;
    return mapped ?? side;
  };
  const left = a.map(onSewingLine);
  const right = b.map(onSewingLine);
  const yoke = measuredYokeSeam(fixture, seam);
  if (yoke && left.length === 1 && right.length === 1) {
    left[0] = { ...left[0]!, lengthMm: yoke.lengths[0] };
    right[0] = { ...right[0]!, lengthMm: yoke.lengths[1] };
    if (sewingContourOnly && yoke.backing) {
      const backing = yoke.backing.side === 0 ? left : right;
      const source = backing[0]!;
      backing.splice(0, 1, ...yoke.backing.runs.map((run) => ({ ...source, ...run })));
    }
    measurable = true;
  }
  return { sides: [left, right] as const, measurable };
}

/** Keep drawn seams discoverable when an imported stitch path cannot be resolved. */
export function shirtSeamDisplaySides(fixture: ShirtFixture, seam: ShirtSeam) {
  return resolveShirtSeamReview(fixture, seam).sides;
}

function seamReviewLengths([a, b]: ReturnType<typeof shirtSeamDisplaySides>) {
  const length = (parts: readonly ShirtSide[]) =>
    parts.reduce((total, { lengthMm }) => total + lengthMm, 0);
  return [length(a), length(b)] as const;
}

export function shirtSeamDisplayLengths(fixture: ShirtFixture, seam: ShirtSeam) {
  return seamReviewLengths(shirtSeamDisplaySides(fixture, seam));
}

export function shirtSeamCheckGeometry(fixture: ShirtFixture, seam: ShirtSeam) {
  const { sides, measurable } = resolveShirtSeamReview(fixture, seam, true);
  if (measurable) return { sides, lengths: seamReviewLengths(sides) };
}

export function previewShirtSeamSpan(
  fixture: ShirtFixture,
  span: ShirtSeamSpan,
  stitchOn: 'sewing' | 'cut' = 'cut',
  proportional?: true,
) {
  try {
    return previewShirtStitchingSide(fixture, resolveSide(fixture, span), stitchOn, proportional);
  } catch {
    return undefined;
  }
}

export function seamSpansOverlap(
  a: Pick<ShirtSide, 'pieceId' | 'contourId' | 'range'>,
  b: Pick<ShirtSide, 'pieceId' | 'contourId' | 'range'>,
) {
  return (
    a.pieceId === b.pieceId &&
    a.contourId === b.contourId &&
    [-1, 0, 1].some(
      (shift) => a.range[0] + 1e-10 < b.range[1] + shift && b.range[0] + shift + 1e-10 < a.range[1],
    )
  );
}


function rebaseShirtArmholeEdit(base: ShirtSeam, edit: ShirtCustomSeam): ShirtCustomSeam {
  const prior = assembly.seams.find(({ id }) => id === edit.id)?.previousSleeveSpans;
  const { pieceId, contourId } = base.sideA;
  if (edit.a.pieceId !== pieceId || !prior?.some(([from, to]) =>
    edit.a.from === `${contourId}:${from}` && edit.a.to === `${contourId}:${to}`,
  )) return edit;
  // A saved override records direction relative to the old cap flank.
  return {
    ...edit,
    a: seamSpanFromSide(base.sideA),
    direction: edit.direction === 'same' ? 'reversed' : 'same',
    notchSections: edit.notchSections ?? base.notchSections,
  };
}

// A previous cap repair wrote operation numbers onto only the six repaired
// seams. Restore the original implicit sequence for that exact saved draft.
function restoreDraftMAssemblyOrder(fixture: ShirtFixture, seams: readonly ShirtCustomSeam[]) {
  if (fixture.sha256 !== draftMWorkspaceSha256) return seams;
  const draftOrder = [
    '028107cc-f8a1-4aae-ac90-38c547d09075', 'd5d4c33a-caeb-4680-aebe-25f5fa3fd21f',
    '2f76f9c5-6fa8-43a0-bdc3-14e9a03a5163', 'abc7c21f-1971-4a64-837e-301efba02c76',
    '4317f422-6088-494d-958c-d7166f62200a', 'f2d70efe-92c0-4a5c-a65e-0dc64b284075',
    '727cde2d-6c20-4f25-8193-7db80165a269', '4398f9f2-009c-433b-aff9-51c3a3b9f71f',
    '6de91ca4-19af-493f-9262-b422b0e29de6', 'd5dd473c-777d-4a90-b86e-46a6dcb7f21a',
    '5f6d62a8-f4b5-4eb5-831f-d5fb3afd9532', '0afe4f03-823a-4fa2-aa09-3464fd3f0a0c',
    '3dcda38c-a2e9-4c96-9eec-456323c2a139', '86902f2f-b3e6-4f53-b62a-eac2c9610e83',
    'ee4f5701-883b-4b48-8055-bc99085bc8a1', 'c32a70ac-2ff2-421a-93ae-06578171a199',
    'a6db1ab1-5c54-4d6c-a68f-3456d1a9541d', '4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b',
    '3b8d0953-99c1-4f45-b4d2-ecdc03f32033', '6d72987b-94ba-426a-9673-9958dce22af0',
  ];
  if (seams.length !== draftOrder.length || seams.some(({ id }, index) => id !== draftOrder[index])) return seams;
  const numbers = seams.flatMap(({ operationNumber }) => operationNumber ?? []).join(',');
  const known = ['100,110,120', '140,150,160', '100,110,120,230,240,250', '260,270,280,140,150,160'];
  if (!known.includes(numbers) ||
      seams.some(({ operationNumber }, i) => operationNumber !== undefined &&
        (i < 9 || i === 12 || i > 15))) return seams;
  return seams.map((seam) => seam.operationNumber === undefined ? seam : { ...seam, operationNumber: undefined });
}

export function applyShirtCustomSeams(
  fixture: ShirtFixture,
  custom: readonly ShirtCustomSeam[],
): ShirtFixture {
  const layers: ShirtCustomSeam[] = (fixture.authoredLayers ?? []).map(({ pieceId, sourceId }) => {
    function perimeter(id: string) {
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === id)!;
      const vertices = piece.contours[0].vertices;
      const start = vertices[0]!.vertexId;
      const middle = vertices[Math.floor(vertices.length / 2)]!.vertexId;
      return [
        { pieceId: id, from: start, to: middle },
        { pieceId: id, from: middle, to: start, crossesOrigin: true },
      ] as const;
    }
    const [a, aTail] = perimeter(sourceId);
    const [b, bTail] = perimeter(pieceId);
    return {
      id: 'layer:' + pieceId,
      name: 'Sew layer · ' + (fixture.pieceDisplayNames.get(pieceId) ?? pieceId),
      direction: 'same',
      a,
      b,
      aTail: [aTail],
      bTail: [bTail],
    };
  });
  if (!custom.length && !layers.length) return fixture;
  const seams = [...fixture.seams];
  const ordered = restoreDraftMAssemblyOrder(fixture, custom);
  let latestOperation = Math.max(0, ...seams.map(({ operationNumber }) => operationNumber),
    ...ordered.map(({ operationNumber }) => operationNumber ?? 0));
  for (const seam of [...ordered, ...layers]) {
    if (
      !seam.id ||
      !seam.name.trim() ||
      (seam.operationNumber !== undefined && (!Number.isSafeInteger(seam.operationNumber) || seam.operationNumber <= 0)) ||
      (seam.direction !== 'same' && seam.direction !== 'reversed') ||
      (seam.plannedRatio !== undefined && (!Number.isFinite(seam.plannedRatio) || seam.plannedRatio <= 0)) ||
      (seam.allowancePress !== undefined && !allowancePressSchema.safeParse(seam.allowancePress).success) ||
      (seam.sectionEase !== undefined && !sectionEaseSchema.safeParse(seam.sectionEase).success) ||
      (seam.stitchOn !== undefined && seam.stitchOn !== 'sewing' && seam.stitchOn !== 'cut')
    )
      throw new Error('Enter a unique seam with a name and a direction.');
    if (seam.finish) seamFinishSchema.parse(seam.finish);
    if (seam.zipper) zipperSchema.parse(seam.zipper);
    const baseIndex = fixture.seams.findIndex(({ id }) => id === seam.id);
    if (seam.preserveBaseGeometry && seam.replaceBaseSpans)
      throw new Error('Choose how to edit the original seam.');
    if (seam.preserveBaseGeometry) {
      if (baseIndex < 0) throw new Error('The original seam is unavailable.');
      const base = fixture.seams[baseIndex]!;
      const rebased = fixture.canonicalShirt ? rebaseShirtArmholeEdit(base, seam) : seam;
      seams[baseIndex] = {
        ...base,
        name: seam.name.trim(),
        direction: rebased.direction,
        stitchOn: seam.stitchOn,
        notchSections: rebased.notchSections ?? base.notchSections,
        proportional: seam.proportional,
        skipFoldMirror: seam.skipFoldMirror,
        plannedRatio: seam.plannedRatio,
        equalLength: seam.equalLength,
        finish: seam.finish,
        zipper: seam.zipper,
        pressFlat: seam.pressFlat,
        allowancePress: seam.allowancePress,
        sectionEase: seam.sectionEase,
      };
      continue;
    }
    const base = seam.replaceBaseSpans ? fixture.seams[baseIndex] : undefined;
    if (seam.replaceBaseSpans && (!base || base.sideA.pieceId !== seam.a.pieceId || base.sideB.pieceId !== seam.b.pieceId))
      throw new Error('The original seam pieces could not be verified.');
    if (!base && seams.some(({ id }) => id === seam.id)) throw new Error('Choose a unique seam ID.');
    const sideA = resolveSide(fixture, seam.a);
    const sideB = resolveSide(fixture, seam.b);
    const sideATail = seam.aTail?.map((span) => resolveSide(fixture, span));
    const sideBTail = seam.bTail?.map((span) => resolveSide(fixture, span));
    const spans = [sideA, ...(sideATail ?? []), sideB, ...(sideBTail ?? [])];
    if (spans.length > 32) throw new Error('Use up to 32 spans per seam.');
    if (spans.some((span, i) => spans.slice(0, i).some((other) => seamSpansOverlap(span, other))))
      throw new Error('The spans of a seam cannot overlap.');
    const operation: ShirtSeam = {
      id: seam.id,
      name: seam.name.trim(),
      direction: seam.direction,
      stitchOn: seam.stitchOn,
      notchSections: seam.notchSections,
      proportional: seam.proportional,
      skipFoldMirror: seam.skipFoldMirror,
      plannedRatio: seam.plannedRatio,
        equalLength: seam.equalLength,
      finish: seam.finish,
      zipper: seam.zipper,
      pressFlat: seam.pressFlat,
      allowancePress: seam.allowancePress,
      sectionEase: seam.sectionEase,
      operationNumber: base?.operationNumber ?? seam.operationNumber ?? (latestOperation += 10),
      sideA,
      sideB,
      sideATail: sideATail?.length ? sideATail : undefined,
      sideBTail: sideBTail?.length ? sideBTail : undefined,
    };
    if (base) seams[baseIndex] = operation;
    else seams.push(operation);
  }
  return { ...fixture, seams: seams.sort((a, b) => a.operationNumber - b.operationNumber) };
}

export function readShirtCustomSeams(fixture: ShirtFixture): readonly ShirtCustomSeam[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(shirtSeamStorageKey(fixture)) ?? '[]');
    if (!Array.isArray(value)) return [];
    applyShirtCustomSeams(fixture, value);
    if (!fixture.canonicalShirt) return restoreDraftMAssemblyOrder(fixture, value);
    return (value as ShirtCustomSeam[]).map((edit) => {
      const base = edit.preserveBaseGeometry && fixture.seams.find(({ id }) => id === edit.id);
      return base ? rebaseShirtArmholeEdit(base, edit) : edit;
    });
  } catch {
    return [];
  }
}
