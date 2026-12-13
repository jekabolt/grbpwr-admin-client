import type { ShirtFixture, ShirtSeam } from './fixture';
import type { ShirtCustomSeam } from './sewing';
import { pairSewingPaths, type SavedSewingSide, type SewingNotch } from './pair-sewing-paths';
import type { PatternMark } from './pattern-marks';
import {
  draftMMatchRecipes,
  draftMSequence,
  draftMPartialSequences,
  draftMRepairedPositions,
  draftMSharedNotches,
  draftMWorkspaceSha256,
  type DraftMMatchRecipe,
  type DraftMPoint,
} from './shirt-m-notch-data';

export function inheritedStitching(
  fixture: Pick<ShirtFixture, 'sha256'>,
  seam: Pick<ShirtSeam, 'stitchOn' | 'operationNumber'>,
) {
  if (fixture.sha256 !== draftMWorkspaceSha256 || seam.stitchOn) return;
  return draftMSequence.find(({ operation }) => operation === seam.operationNumber)?.stitching;
}

// A repair once numbered just part of the archive. Restrict sequence
// recovery to an exact copy of the saved operations in their original order.
export function restoredOperationOrder(
  fixture: Pick<ShirtFixture, 'sha256'>,
  seams: readonly ShirtCustomSeam[],
) {
  if (
    fixture.sha256 !== draftMWorkspaceSha256 ||
    seams.length !== draftMSequence.length ||
    seams.some(({ id }, index) => id !== draftMSequence[index]!.id)
  )
    return seams;
  const numbers = seams.flatMap(({ operationNumber }) => operationNumber ?? []).join(',');
  if (
    !draftMPartialSequences.includes(numbers) ||
    seams.some(
      ({ operationNumber }, i) =>
        operationNumber !== undefined && !draftMRepairedPositions.includes(i),
    )
  )
    return seams;
  return seams.map((seam) =>
    seam.operationNumber === undefined ? seam : { ...seam, operationNumber: undefined },
  );
}

type Point = Readonly<{ x: number; y: number }>;
type Camera = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
type Piece = Readonly<{ pieceId: string; cameraMm: Camera }>;
type Seam = Readonly<{
  id: string;
  operationNumber: number;
  direction: 'same' | 'reversed';
  a: SavedSewingSide;
  b: SavedSewingSide;
}>;
type Match = Readonly<{
  markIds: readonly [string, string];
  origin: 'authored' | 'projected';
  aSewing: Point;
  bSewing: Point;
}>;
type MatchedOperation = Seam & Readonly<{ matches: readonly Match[] }>;
type UnresolvedOperation = Readonly<{
  id: string;
  operationNumber: number;
  reason: 'saved-span-changed' | 'notch-changed' | 'notch-conflict' | 'sewing-path-changed';
}>;

const materialToleranceMm = 0.024;
const point = ([x, y]: DraftMPoint): Point => ({ x, y });
const near = (a: Point, b: DraftMPoint) =>
  Math.hypot(a.x - b[0], a.y - b[1]) <= materialToleranceMm;
const inMaterial = ({ minX, minY, maxX, maxY }: Camera, { x, y }: Point): Point => ({
  x: minX + x * (maxX - minX),
  y: minY + y * (maxY - minY),
});
const fromMaterial = ({ minX, minY, maxX, maxY }: Camera, [x, y]: DraftMPoint): Point => ({
  x: (x - minX) / (maxX - minX),
  y: (y - minY) / (maxY - minY),
});

function matchesSpan(side: SavedSewingSide, expected: DraftMMatchRecipe['a']) {
  const span = side.spans[0];
  const start = span?.cutStations[0];
  const end = span?.cutStations.at(-1);
  return (
    side.spans.length === 1 &&
    span?.pieceId === expected.pieceId &&
    Boolean(span.walkBackward) === expected.walkBackward &&
    start &&
    end &&
    near(start, expected.cutEnds[0]) &&
    near(end, expected.cutEnds[1])
  );
}

function addNotchPair(
  recipe: DraftMMatchRecipe,
  side: 'a' | 'b',
  saved: SavedSewingSide,
): SavedSewingSide {
  const pairs =
    side === 'b' && recipe.direction === 'reversed' ? [...recipe.pairs].reverse() : recipe.pairs;
  const notches: SewingNotch[] = pairs.map((pair) => ({
    spanIndex: 0,
    on: 'sewing',
    point: point(pair[side].sewing),
    matchKey: pair.a.id,
    sourceId: pair[side].id,
  }));
  return { ...saved, notches };
}

function sharedEndNotch(operation: number, side: 'a' | 'b', notch: SewingNotch) {
  if (side !== 'a' || notch.spanIndex !== 0) return false;
  const shared = draftMSharedNotches.find((row) => row.operation === operation);
  if (!shared) return false;
  const other = draftMMatchRecipes.find((row) => row.operationNumber === shared.neighbour);
  const mark = other?.pairs.at(shared.index)?.a;
  return !!mark && near(notch.point, mark[notch.on === 'sewing' ? 'sewing' : 'cut']);
}

/** Resolve seven operations in one known M draft. A changed span or mark requires a fresh match. */
export function shirtMNotchMigrations(
  input: Readonly<{
    workspaceSha256: string;
    pieces: readonly Piece[];
    seams: readonly Seam[];
    marks: readonly PatternMark[];
  }>,
): Readonly<{
  addedMarks: readonly PatternMark[];
  operations: readonly MatchedOperation[];
  unresolved: readonly UnresolvedOperation[];
}> {
  const addedMarks: PatternMark[] = [];
  const operations: MatchedOperation[] = [];
  const unresolved: UnresolvedOperation[] = [];
  if (input.workspaceSha256 !== draftMWorkspaceSha256)
    return { addedMarks, operations, unresolved };
  const markById = new Map(input.marks.map((mark) => [mark.id, mark]));
  for (const seam of input.seams) {
    const recipe = draftMMatchRecipes.find(
      ({ id, operationNumber }) => id === seam.id && operationNumber === seam.operationNumber,
    );
    if (!recipe) continue;
    const fail = (reason: UnresolvedOperation['reason']) =>
      unresolved.push({ id: seam.id, operationNumber: seam.operationNumber, reason });
    if (
      recipe.direction !== seam.direction ||
      !matchesSpan(seam.a, recipe.a) ||
      !matchesSpan(seam.b, recipe.b)
    ) {
      fail('saved-span-changed');
      continue;
    }
    const aPiece = input.pieces.find(({ pieceId }) => pieceId === recipe.a.pieceId);
    const bPiece = input.pieces.find(({ pieceId }) => pieceId === recipe.b.pieceId);
    if (!aPiece || !bPiece) {
      fail('saved-span-changed');
      continue;
    }
    // A real mark on either saved path takes precedence over a recorded projection.
    if (
      ['a', 'b'].some((sideName) => {
        const side = sideName as 'a' | 'b';
        return seam[side].notches?.some(
          (notch) =>
            !sharedEndNotch(seam.operationNumber, side, notch) &&
            (notch.spanIndex !== 0 ||
              !recipe.pairs.some((pair) =>
                near(notch.point, pair[side][notch.on === 'sewing' ? 'sewing' : 'cut']),
              )),
        );
      })
    ) {
      fail('notch-conflict');
      continue;
    }
    const newMarks: PatternMark[] = [];
    let invalid = false;
    for (const pair of recipe.pairs) {
      for (const { piece, notch } of [
        { piece: aPiece, notch: pair.a },
        { piece: bPiece, notch: pair.b },
      ]) {
        const { pieceId, cameraMm } = piece;
        const mark = markById.get(notch.id);
        const base = mark?.points[0];
        if (!mark && notch.tip) {
          newMarks.push({
            id: notch.id,
            pieceId,
            mode: 'notch',
            points: [fromMaterial(cameraMm, notch.cut), fromMaterial(cameraMm, notch.tip)],
          });
          continue;
        }
        const tip = mark?.points[1];
        if (
          mark?.mode !== 'notch' ||
          mark.pieceId !== pieceId ||
          mark.edges ||
          !base ||
          !near(inMaterial(cameraMm, base), notch.cut) ||
          (notch.tip && (!tip || !near(inMaterial(cameraMm, tip), notch.tip)))
        )
          invalid = true;
      }
    }
    if (invalid) {
      fail('notch-changed');
      continue;
    }
    const a = addNotchPair(recipe, 'a', seam.a);
    const b = addNotchPair(recipe, 'b', seam.b);
    const result = pairSewingPaths({
      a,
      b,
      direction: seam.direction,
      notchToleranceMm: materialToleranceMm,
    });
    if (
      result.status !== 'matched' ||
      result.pairs.some((pair) => pair.a.source !== 'sewing' || pair.b.source !== 'sewing') ||
      result.pairs.filter((pair) => pair.notch).length !== recipe.pairs.length
    ) {
      fail('sewing-path-changed');
      continue;
    }
    operations.push({
      ...seam,
      a,
      b,
      matches: recipe.pairs.map(({ a, b }) => ({
        markIds: [a.id, b.id],
        origin: b.tip ? 'projected' : 'authored',
        aSewing: point(a.sewing),
        bSewing: point(b.sewing),
      })),
    });
    addedMarks.push(...newMarks);
  }
  return { addedMarks, operations, unresolved };
}
