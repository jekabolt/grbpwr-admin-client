import { wsLocal } from 'lib/workspace/storage';
import assembly from './assembly.json';
import { clothFoldSchema } from './cloth-fold';
import { savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtSide } from './fixture';
import {
  applyShirtDrawnMarks,
  fromPieceFraction,
  patternMarksKey,
  readPatternMarks,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';
import { gradedGuide, guideTranslation } from './pre-fold-guides';
import {
  applyShirtCustomSeams,
  readShirtCustomSeams,
  shirtConstructionFeatures,
  shirtSeamStorageKey,
  type ShirtCustomSeam,
  type ShirtSeamSpan,
} from './sewing';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { shirtMNotchMigrations } from './shirt-m-notch-migration';

function span(side: ShirtSide): ShirtSeamSpan {
  return {
    pieceId: side.pieceId,
    from: side.vertexIds[0]!,
    to: side.vertexIds.at(-1)!,
    crossesOrigin: side.range[1] >= 1,
    walkBackward: side.walkBackward,
  };
}

export const sampleProject = 'sample';

// Use only the original pattern and its verified RUL expansion. Personal
// edits to another size are never defaults for the newly opened size.
function transferTurn(source: ShirtFixture, target: ShirtFixture, mark: PatternMark): PatternMark {
  const lines = (fixture: ShirtFixture, pieceId: string) =>
    (shirtConstructionFeatures(fixture, pieceId)?.internal ?? [])
      .filter((line) => !line.closed)
      .map((line) => line.pts);
  const transfer = ({ pieceId, points }: Pick<PatternMark, 'pieceId' | 'points'>) => {
    const before = source.pieces.find((piece) => piece.pieceId === pieceId);
    const after = target.pieces.find((piece) => piece.pieceId === pieceId);
    if (!before || !after) throw Error('The selected size is missing a piece for the fold.');
    const path = gradedGuide(
      lines(source, pieceId),
      lines(target, pieceId),
      points.map((p) => fromPieceFraction(before, p)),
    );
    if (!path) throw Error('The selected size is missing the original fold line.');
    return { path, points: path.map((p) => toPieceFraction(after, p)) };
  };
  const main = transfer(mark);
  const fold = mark.clothFold;
  const mate = fold?.innerLayer;
  if (!fold || !mate) return { ...mark, points: main.points };
  const inner = transfer(mate);
  if (!guideTranslation(main.path, inner.path))
    throw Error('The two fold lines no longer match in the selected size.');
  return {
    ...mark,
    points: main.points,
    clothFold: { ...fold, innerLayer: { pieceId: mate.pieceId, points: inner.points } },
  };
}

function readPresetTurns(source: ShirtFixture, target: ShirtFixture) {
  return assembly.patternMarks
    .filter((mark) => mark.clothFold?.beforeSewing && mark.clothFold.preFold)
    .map((mark) => {
      const { mode } = mark;
      if (mode !== 'line' && mode !== 'curve') throw Error('A fold needs a line or curve.');
      return transferTurn(source, target, {
        ...mark,
        mode,
        clothFold: clothFoldSchema.parse(mark.clothFold),
      });
    });
}

// An archive stores the construction of its open size. Only an unchanged
// set of original turns establishes defaults for the other RUL sizes.
function archivedPresetTurns(source: ShirtFixture, target: ShirtFixture) {
  if (source.sha256 !== assembly.sha256) return [];
  const owner = { ...source, archiveId: target.archiveId };
  const saved = readPatternMarks(owner).filter((mark) => mark.clothFold?.preFold);
  if (!saved.length) return [];
  const original = readPresetTurns(source, source);
  const matches = (turn: PatternMark) =>
    saved.some(
      (mark) =>
        mark.id === turn.id &&
        mark.pieceId === turn.pieceId &&
        mark.mode === turn.mode &&
        mark.foldGuide === turn.foldGuide &&
        mark.guideline === turn.guideline &&
        mark.points.length === turn.points.length &&
        mark.points.every(
          ({ x, y }, i) => Math.hypot(x - turn.points[i]!.x, y - turn.points[i]!.y) < 1e-10,
        ) &&
        JSON.stringify(clothFoldSchema.parse(mark.clothFold)) === JSON.stringify(turn.clothFold),
    );
  return saved.length === original.length && original.every(matches)
    ? readPresetTurns(source, target)
    : [];
}

export function readConstructionMarks(
  fixture: ShirtFixture,
  { initialSample, original }: { initialSample?: boolean; original?: ShirtFixture } = {},
) {
  // The authored seams need their pre-sewing turns, including paired plies.
  // A project (even one with all turns removed) supplies its own operations.
  const sample = fixture.canonicalShirt && (initialSample || fixture.archiveId === sampleProject);
  const initial = fixture.sheetLayers
    ? [...(fixture.sheetLayers.folds ?? []), ...(fixture.sheetLayers.irons ?? [])]
    : fixture.canonicalShirt &&
        (fixture.sha256 === assembly.sha256 ||
          fixture.equivalentTemplateSource === fixture.sha256) &&
        !fixture.archiveId
      ? assembly.patternMarks.filter(
          ({ clothFold }) => clothFold?.beforeSewing && clothFold.preFold,
        )
      : [];
  const source = fixture.gradedShirt
    ? fixture.gradeSource
    : fixture.canonicalShirt && !fixture.archiveId && original?.sha256 === fixture.sha256
      ? original
      : undefined;
  return readPatternMarks(
    fixture,
    source && !fixture.sheetLayers
      ? () =>
          fixture.archiveId && fixture.archiveId !== sampleProject
            ? archivedPresetTurns(source, fixture)
            : readPresetTurns(source, fixture)
      : sample
        ? assembly.patternMarks
        : initial,
  );
}

export function readShirtConstructionEdits(fixture: ShirtFixture, initialSample = false) {
  let marks = readConstructionMarks(fixture, { initialSample });
  // Before seam turns were editable the card provided them implicitly.
  // Migrate once. A later removal, including an empty list, is intentional.
  const turns = fixture.sheetLayers?.folds?.filter((m) => m.foldAtSeam);
  if (turns?.length) {
    const key = patternMarksKey(fixture);
    if (wsLocal.getItem(key + ':seam-turns') !== 'true') {
      if (marks.length && !marks.some((m) => m.foldAtSeam) && marks.some((m) => m.iron)) {
        marks = [...marks, ...turns];
        wsLocal.setItem(key, JSON.stringify(marks));
      }
      wsLocal.setItem(key + ':seam-turns', 'true');
    }
  }
  const seams = readShirtCustomSeams(fixture);
  const edits = { marks, seams };
  if (fixture.sha256 !== draftMWorkspaceSha256) return edits;

  const versionKey = `${shirtSeamStorageKey(fixture)}:paired-construction`;
  if (wsLocal.getItem(versionKey)) return edits;

  const current = applyShirtDrawnMarks(applyShirtCustomSeams(fixture, seams), marks);
  const additions = shirtMNotchMigrations({
    workspaceSha256: fixture.sha256,
    pieces: current.pieces,
    seams: current.seams
      .filter(({ stitchOn }) => stitchOn !== 'cut')
      .map((seam) => savedShirtPatternSeam(current, seam, 'sewing')),
    marks,
  });
  const nextMarks = [...marks, ...additions.addedMarks];
  const selected = new Set(additions.operations.map(({ id }) => id));
  const nextSeams = new Map(seams.map((seam) => [seam.id, seam]));
  for (const seam of current.seams) {
    if (seam.stitchOn || !selected.has(seam.id)) continue;
    const saved: ShirtCustomSeam = nextSeams.get(seam.id) ?? {
      id: seam.id,
      name: seam.name,
      direction: seam.direction,
      a: span(seam.sideA),
      b: span(seam.sideB),
      preserveBaseGeometry: true,
    };
    nextSeams.set(seam.id, { ...saved, stitchOn: 'sewing' });
  }
  const construction = { marks: nextMarks, seams: [...nextSeams.values()] };
  wsLocal.setItem(patternMarksKey(fixture), JSON.stringify(construction.marks));
  wsLocal.setItem(shirtSeamStorageKey(fixture), JSON.stringify(construction.seams));
  wsLocal.setItem(versionKey, '1');
  return construction;
}
