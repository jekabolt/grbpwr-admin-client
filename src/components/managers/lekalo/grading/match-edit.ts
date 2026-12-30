import type { PieceGrading } from './operations';
import type { PairReading } from './pairs';
import { inspectSeamMarks } from '../fashioncraft-pattern-seams';
import { seamChains } from '../seam-chain';
import { gradingSchema, saveGradeSheet, gradeSheetFor } from './document';
import { matchPreview, seamMatchFor, type MatchStation } from './seam-registration';

export function matchEdit(model: PieceGrading, row: PairReading) {
  const { size, diagnostic, walkSource: fixture } = row;
  const seam = diagnostic?.seam;
  if (
    !fixture ||
    !diagnostic ||
    !seam ||
    fixture.projection.sizeToken !== size ||
    row.line !== 'Sewing' ||
    diagnostic?.passes
  )
    return;
  const { workspace, sheet } = model;
  const saved = workspace.grading?.seamMatches?.find((m) => m.seam === seam.id && m.size === size);
  if (!saved && !row.notchIssue) return;
  if (!saved && seamMatchFor(fixture, seam)) return;
  const pieces = new Set(
    seamChains(seam)
      .flat()
      .map((s) => s.pieceId),
  );
  if (!pieces.has(sheet.pieceId)) return;
  for (const id of pieces) {
    const part = id === sheet.pieceId ? sheet : gradeSheetFor(model.fixture, workspace, id);
    if (
      part.locked.includes(size) ||
      part.omitted?.includes(size) ||
      part.heightGrid?.cells.some((c) => c.key === size) ||
      part.rows.some((r) => r.size === size && r.sourceSize && r.sourceSize !== size) ||
      part.marks?.some((m) => m.size === size && m.kind === 'notches')
    )
      return;
  }
  const input = inspectSeamMarks(fixture, seam);
  if (!input && !saved) return;
  if (input) {
    for (const side of ['a', 'b'] as const) {
      const length = input[side].length;
      if (Math.abs(length - diagnostic[side]) > 0.1)
        return { issue: { side: side.toUpperCase(), length, sewn: diagnostic[side] } };
    }
  }
  return { edit: { model, fixture, size, seam, saved, input } };
}
export type MatchEdit = NonNullable<NonNullable<ReturnType<typeof matchEdit>>['edit']>;

export function commitMatch(edit: MatchEdit, pairs?: MatchStation[]) {
  const { model, input, seam, size } = edit;
  const { workspace, sheet } = model;
  const state = saveGradeSheet(workspace, sheet);
  const records = (state.grading?.seamMatches ?? []).filter(
    (m) => m.size !== size || m.seam !== seam.id,
  );
  if (pairs) {
    if (!input) throw Error('Review the sewing paths first.');
    const { record, remaining } = matchPreview(input, pairs);
    if (remaining) throw Error('Match all interior marks first.');
    records.push(record);
  }
  const grading = gradingSchema.parse({
    ...state.grading,
    seamMatches: records.length ? records : undefined,
  });
  return { ...state, grading };
}
