import assembly from './assembly.json';
import { savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtSide } from './fixture';
import { applyShirtDrawnMarks, patternMarksKey, readPatternMarks } from './pattern-marks';
import {
  applyShirtCustomSeams,
  readShirtCustomSeams,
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

export function readShirtConstructionEdits(fixture: ShirtFixture, initialSample = false) {
  // The authored seams need their pre-sewing turns, including paired plies.
  // A project (even one with all turns removed) supplies its own operations.
  const sample = fixture.canonicalShirt && (initialSample || fixture.archiveId === sampleProject);
  const initial = fixture.sheetLayers
    ? [...(fixture.sheetLayers.folds ?? []), ...(fixture.sheetLayers.irons ?? [])]
    : fixture.canonicalShirt && fixture.sha256 === assembly.sha256 && !fixture.archiveId
      ? assembly.patternMarks.filter(
          ({ clothFold }) => clothFold?.beforeSewing && clothFold.preFold,
        )
      : [];
  let marks = readPatternMarks(fixture, sample ? assembly.patternMarks : initial);
  // Before seam turns were editable the card provided them implicitly.
  // Migrate once. A later removal, including an empty list, is intentional.
  const turns = fixture.sheetLayers?.folds?.filter((m) => m.foldAtSeam);
  if (turns?.length) {
    const key = patternMarksKey(fixture);
    if (localStorage.getItem(key + ':seam-turns') !== 'true') {
      if (marks.length && !marks.some((m) => m.foldAtSeam) && marks.some((m) => m.iron)) {
        marks = [...marks, ...turns];
        localStorage.setItem(key, JSON.stringify(marks));
      }
      localStorage.setItem(key + ':seam-turns', 'true');
    }
  }
  const seams = readShirtCustomSeams(fixture);
  const edits = { marks, seams };
  if (fixture.sha256 !== draftMWorkspaceSha256) return edits;

  const versionKey = `${shirtSeamStorageKey(fixture)}:paired-construction`;
  if (localStorage.getItem(versionKey)) return edits;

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
  localStorage.setItem(patternMarksKey(fixture), JSON.stringify(construction.marks));
  localStorage.setItem(shirtSeamStorageKey(fixture), JSON.stringify(construction.seams));
  localStorage.setItem(versionKey, '1');
  return construction;
}
