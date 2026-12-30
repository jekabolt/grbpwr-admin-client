import { shirtWorkspaceIdentity, type ShirtFixture } from '../fixture';
import { contourBackup } from '../contour-storage';
import { shirtDartsKey } from '../darts';
import { elasticKey } from '../elastic';
import { fastenersKey } from '../fasteners';
import { skippedSeamIdsKey } from '../fitting-operations';
import { markPath, patternMarksKey, readPatternMarks } from '../pattern-marks';
import { readShirtPieceEdits, shirtPieceStorageKey } from '../piece-edits';
import { shirtPomsKey } from '../points-of-measure';
import { shirtSeamStorageKey, shirtStitchingContour } from '../sewing';
import {
  readShirtSizeState,
  sizeRangeKey,
  sizeEdits,
  type ShirtSizeRangeEdits,
} from '../size-range';
import { linkedPartner } from '../symmetry';
import { applyWorkspacePattern, workspacePatternKey } from '../workspace-pieces';
import { offsetWriter } from './offset-storage';
import { verifyOffsetTargets } from './offset-targets';
import type { SizeDocument, SizePreview } from './seam-offset';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function sizeOffsetProject(
  owner: ShirtFixture,
  doc: SizeDocument,
  saved: ShirtSizeRangeEdits,
  record: <T>(before: T, after: T, write: (value: T) => void) => void,
  refresh: (edits: ShirtSizeRangeEdits) => void,
) {
  const { fixture, raw, geometry } = doc;
  const size = fixture.projection.sizeToken;
  const identity = shirtWorkspaceIdentity(raw);
  if (
    !raw.gradedShirt ||
    sizeRangeKey(raw) !== sizeRangeKey(owner) ||
    size === owner.projection.sizeToken ||
    identity === shirtWorkspaceIdentity(owner)
  )
    throw Error('Open the original grading project to edit this size.');
  const backup = contourBackup(identity + ':' + size);
  if (backup.read()) throw Error('Finish the open contour draft in ' + size + ' first.');
  const writer = offsetWriter(
    shirtPieceStorageKey(raw),
    sizeRangeKey(owner),
    workspacePatternKey(raw),
    patternMarksKey(raw),
    [
      workspacePatternKey(owner),
      shirtPieceStorageKey(owner),
      patternMarksKey(owner),
      shirtSeamStorageKey(owner),
      shirtSeamStorageKey(raw),
      shirtPomsKey(raw),
      fastenersKey(raw),
      shirtDartsKey(identity),
      elasticKey(identity),
      skippedSeamIdsKey(raw),
    ],
  );
  const current = readShirtSizeState(raw);
  for (const key of [
    'edits',
    'marks',
    'geometry',
    'seams',
    'poms',
    'darts',
    'elastic',
    'fasteners',
  ] as const) {
    if (!same(doc[key], current[key]))
      throw Error('Reopen the seam to review updated construction.');
  }
  const [pieces, range, pattern, drawing] = writer.initial;
  const prior = JSON.parse(pieces ?? '{}');
  if (
    !same(sizeEdits.parse(JSON.parse(range ?? '{}')), saved) ||
    !same(JSON.parse(drawing ?? '[]'), doc.marks) ||
    !prior ||
    typeof prior !== 'object' ||
    Array.isArray(prior) ||
    Object.keys(prior).some((p) => !same(prior[p], doc.edits[p]))
  )
    throw Error('Reopen the size to review its saved changes.');
  return (_selected: string, plan: SizePreview) => {
    const changed = Object.keys(plan.edits).filter((id) => !same(plan.edits[id], doc.edits[id]));
    if (!changed.length) throw Error('No changes to apply.');
    const updates = { ...prior };
    for (const piece of changed) {
      const touches = ({ pieceId }: { pieceId: string }) => pieceId === piece;
      if (
        doc.edits[piece]?.lockMovement ||
        [geometry, raw.gradingOrigin?.geometry].some(
          (g) =>
            linkedPartner(g?.symmetryLinks ?? [], piece) ||
            g?.grading?.sheets.some(
              (s) =>
                s.pieceId === piece &&
                (s.rows.some((r) => r.size === size && r.override) ||
                  s.marks?.some((m) => m.size === size)),
            ),
        ) ||
        doc.darts.some(touches) ||
        doc.elastic.some(touches) ||
        doc.fasteners.some((f) => touches(f.a) || touches(f.b)) ||
        fixture.authoredLayers?.some((l) => l.sourceId === piece || touches(l)) ||
        fixture.authoredInterfacings?.has(piece) ||
        fixture.authoredFinishes?.has(piece) ||
        fixture.allowanceProfiles?.has(piece)
      )
        throw Error('Open this size in Contour Edit to review linked construction.');
      updates[piece] = plan.edits[piece];
    }
    const next = { ...saved, [size]: { independent: true } };
    const base = applyWorkspacePattern(raw, geometry);
    verifyOffsetTargets(base, fixture, plan.fixture, doc.seams, new Set(changed));
    const values: typeof writer.initial = [
      JSON.stringify(updates),
      JSON.stringify(next),
      pattern ?? JSON.stringify(geometry),
      same(plan.marks, doc.marks) ? drawing : JSON.stringify(plan.marks),
    ];
    record(false, true, (forward) => {
      backup.check();
      const expected = forward ? plan.fixture : fixture;
      writer.write(forward ? values : writer.initial, () => {
        const result = doc.rebuild(base, readShirtPieceEdits(base));
        const shape = (f: ShirtFixture) =>
          f.pieces.map((p) => [p.pieceId, p.contours, shirtStitchingContour(f, p.pieceId)]);
        const paths = (f: ShirtFixture) =>
          f.authoredPatternMarks?.map((m) => [m.id, markPath(f, m)]);
        if (
          !same(readPatternMarks(base), forward ? plan.marks : doc.marks) ||
          !same(paths(expected), paths(result)) ||
          !same(shape(expected), shape(result)) ||
          !same(expected.seams, result.seams)
        )
          throw Error('The saved shape differs from the preview. Changes reverted.');
      });
      refresh(forward ? next : saved);
    });
  };
}
