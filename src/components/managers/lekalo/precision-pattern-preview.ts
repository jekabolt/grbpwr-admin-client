import { dist, distanceToPolyline, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import {
  shirtConstructionFeatures,
  shirtGeneratedCut,
  shirtSeamCheckGeometry,
  shirtSeamDisplaySides,
  shirtStitchingContour,
  shirtUnverifiedStitchPieces,
} from './sewing';
import { zipperFoldConstruction } from './zipper-fold';

export type PrecisionComparison = Readonly<{
  before: readonly ShirtPoint[];
  after: readonly ShirtPoint[];
  closed?: boolean;
}>;

export type PrecisionSeamChange = Readonly<{
  id: string;
  name: string;
  before?: readonly [number, number];
  after?: readonly [number, number];
  sideNames: readonly string[];
  shapeChanged?: boolean;
  sides: readonly (readonly ShirtSide[])[];
}>;

type MillimeterChange = Readonly<{ label: string; before: number; after: number }>;

export type PrecisionPreview = Readonly<{
  dimensions: readonly MillimeterChange[];
  pointShiftMm?: number;
  pieces: ReadonlyMap<string, readonly PrecisionComparison[]>;
  seams: readonly PrecisionSeamChange[];
}>;

const toleranceMm = 0.02;

function samePath(a: readonly ShirtPoint[], b: readonly ShirtPoint[], closed: boolean) {
  if (a.length === b.length && a.every((point, index) => dist(point, b[index]!) <= toleranceMm))
    return true;
  if (!closed && (dist(a[0]!, b[0]!) > toleranceMm || dist(a.at(-1)!, b.at(-1)!) > toleranceMm))
    return false;
  const lengthA = pathOf(a, closed)?.total ?? 0;
  const lengthB = pathOf(b, closed)?.total ?? 0;
  return (
    Math.abs(lengthA - lengthB) <= toleranceMm &&
    a.every((point) => distanceToPolyline(point, b, closed) <= toleranceMm) &&
    b.every((point) => distanceToPolyline(point, a, closed) <= toleranceMm)
  );
}

export function shownPrecisionCut(fixture: ShirtFixture, piece: ShirtFixture['pieces'][number]) {
  const net = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const dartOrFinish =
    fixture.authoredDartCuts?.get(piece.pieceId) ?? fixture.finishingCuts?.get(piece.pieceId);
  if (fixture.seams.some(({ zipper }) => zipper)) {
    const input =
      dartOrFinish ?? shirtConstructionFeatures(fixture, piece.pieceId)?.seamAllowance?.cut ?? net;
    const construction = zipperFoldConstruction(fixture, piece.pieceId, input);
    if (construction.folds.length) return construction.outline;
  }
  return dartOrFinish ?? shirtGeneratedCut(fixture, piece.pieceId) ?? net;
}

function differentSide(a: readonly ShirtSide[], b: readonly ShirtSide[]) {
  return (
    a.length !== b.length ||
    a.some(({ pieceId, samples }, index) => {
      const next = b[index]!;
      if (pieceId !== next.pieceId || samples.length < 2 || next.samples.length < 2)
        return pieceId !== next.pieceId || samples.length !== next.samples.length;
      return !samePath(samples, next.samples, false);
    })
  );
}

function bounds(points: readonly ShirtPoint[]) {
  const x = points.map((point) => point.x);
  const y = points.map((point) => point.y);
  return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)] as const;
}

export function comparePrecisionEdit(
  before: ShirtFixture,
  after: ShirtFixture,
  pieceId: string,
  options: {
    line?: PrecisionComparison;
    sewingDimensions?: boolean;
    includeStationarySeams?: boolean;
    affectedPieceIds?: ReadonlySet<string>;
    watch?: ReadonlySet<string>;
    pointShiftMm?: number;
    pieceLabels?: ReadonlyMap<string, string>;
  } = {},
): PrecisionPreview {
  const { line, sewingDimensions, pointShiftMm, pieceLabels } = options;
  const pieces = new Map<string, PrecisionComparison[]>();
  const changedPieces = new Set(options.affectedPieceIds ?? [pieceId]);
  let dimensions: MillimeterChange[] = [];
  if (line) {
    dimensions = [
      {
        label: 'Line length',
        before: pathOf(line.before, false)?.total ?? 0,
        after: pathOf(line.after, false)?.total ?? 0,
      },
    ];
    pieces.set(pieceId, [line]);
  }

  for (const piece of before.pieces) {
    const candidate = after.pieces.find(({ pieceId }) => pieceId === piece.pieceId);
    if (!candidate) continue;
    const id = piece.pieceId;
    const cut = shownPrecisionCut(before, piece);
    const newCut = shownPrecisionCut(after, candidate);
    const sewing = shirtStitchingContour(before, id);
    const newSewing = shirtStitchingContour(after, id);
    const cutChanged = !samePath(cut, newCut, true);
    const sewingChanged = sewing && newSewing && !samePath(sewing, newSewing, true);
    if (cutChanged || sewingChanged) {
      changedPieces.add(id);
      const paths = pieces.get(id) ?? [];
      if (cutChanged) paths.push({ before: cut, after: newCut, closed: true });
      if (
        sewingChanged &&
        (!cutChanged || !samePath(cut, sewing, true) || !samePath(newCut, newSewing, true))
      )
        paths.push({ before: sewing, after: newSewing, closed: true });
      pieces.set(id, paths);
    }
    if (!line && id === pieceId) {
      const useSewing = sewingDimensions && Boolean(sewing && newSewing);
      const current = bounds(useSewing ? sewing! : cut);
      const next = bounds(useSewing ? newSewing! : newCut);
      const label = useSewing ? 'Sewing' : 'Cut';
      dimensions = [
        { label: label + ' width', before: current[0], after: next[0] },
        { label: label + ' height', before: current[1], after: next[1] },
      ];
    }
  }

  const lengths = (fixture: ShirtFixture, seam: ShirtFixture['seams'][number]) =>
    shirtUnverifiedStitchPieces(fixture, seam).length
      ? undefined
      : shirtSeamCheckGeometry(fixture, seam)?.lengths;
  const previousSeams = new Map(before.seams.map((seam) => [seam.id, seam]));
  const nextSeams = new Map(after.seams.map((seam) => [seam.id, seam]));
  const seams: PrecisionSeamChange[] = [];
  for (const id of new Set([...previousSeams.keys(), ...nextSeams.keys()])) {
    const previous = previousSeams.get(id);
    const next = nextSeams.get(id);
    const seam = next ?? previous!;
    if (seam.id.startsWith('layer:')) continue;
    const touches = [previous, next].some(
      (entry) =>
        entry &&
        [entry.sideA, entry.sideB, ...(entry.sideATail ?? []), ...(entry.sideBTail ?? [])].some(
          ({ pieceId }) => changedPieces.has(pieceId),
        ),
    );
    if (
      !touches &&
      !options.watch?.has(id) &&
      (!options.includeStationarySeams || (previous && next))
    )
      continue;
    const sidesBefore = previous && shirtSeamDisplaySides(before, previous);
    const sidesAfter = next && shirtSeamDisplaySides(after, next);
    const lengthsBefore = previous && lengths(before, previous);
    const lengthsAfter = next && lengths(after, next);
    if (
      !options.includeStationarySeams &&
      sidesBefore &&
      sidesAfter &&
      !differentSide(sidesBefore[0], sidesAfter[0]) &&
      !differentSide(sidesBefore[1], sidesAfter[1]) &&
      ((!lengthsBefore && !lengthsAfter) ||
        (lengthsBefore &&
          lengthsAfter &&
          lengthsBefore.every(
            (length, index) => Math.abs(length - lengthsAfter[index]!) <= toleranceMm,
          )))
    )
      continue;
    const sides = sidesAfter ?? sidesBefore ?? [];
    const fixture = next ? after : before;
    const sideNames = sides.map((parts) =>
      [
        ...new Set(
          parts.map(
            ({ pieceId }) =>
              pieceLabels?.get(pieceId) ?? fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
          ),
        ),
      ].join(' / '),
    );
    seams.push({
      id,
      name: seam.name,
      before: lengthsBefore,
      after: lengthsAfter,
      sideNames,
      shapeChanged:
        options.includeStationarySeams &&
        !!sidesBefore &&
        !!sidesAfter &&
        (differentSide(sidesBefore[0], sidesAfter[0]) ||
          differentSide(sidesBefore[1], sidesAfter[1])),
      sides,
    });
  }
  return { dimensions, pointShiftMm, pieces, seams };
}
