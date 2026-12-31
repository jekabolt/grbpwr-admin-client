import type { ShirtFixture } from './fixture';
import { type ShirtPieceEdit, type ShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import {
  checkPairChange,
  checkPairTransaction,
  pairEdit,
  pairNotches,
  type PairChoice,
} from './production-pair';
import { productionLayers } from './production-layers';
import { sameCut } from './outline-readback';
import { checkChangedPieces } from './studio-check';
import type { SymmetryLink } from './symmetry';

export type GroupChoice = PairChoice | { mode: 'grain'; angle: number };
export type GroupPlan = ReturnType<typeof prepareProductionGroup>;
type Stage = (
  id: string,
  edit: ShirtPieceEdit,
  prior: ShirtPieceEdits,
  drawing: ShirtFixture,
) => { next: ShirtPieceEdits; preview: ShirtFixture };
export type GroupChange = (ids: string[], choice: GroupChoice) => GroupPlan;

export function layersFor(f: ShirtFixture, id: string) {
  const piece = f.tableProjection.pieces.find((p) => p.pieceId === id);
  if (!piece) throw Error('Missing piece.');
  return productionLayers(f, piece);
}

export function groupException(
  f: ShirtFixture,
  edits: ShirtPieceEdits,
  id: string,
  grain: boolean,
) {
  if (edits[id]?.lockMovement) return 'Locked';
  if (
    grain &&
    (edits[id]?.grainAngleDeg != null ||
      f.authoredPatternMarks?.some((m) => m.mode === 'grainline' && m.pieceId === id))
  )
    return 'Review the existing grainline';
}

// No history, storage or UI writes during staging. Every step uses the full
// assembly from the previous step. A later lock may invalidate an earlier
// outline, so validate the combined drawing again before exposing a plan.
export function prepareProductionGroup(
  base: ShirtFixture,
  original: ShirtFixture,
  edits: ShirtPieceEdits,
  links: readonly SymmetryLink[],
  ids: string[],
  choice: GroupChoice,
  stage: Stage,
) {
  const wanted = new Set(ids);
  if (!wanted.size || wanted.size !== ids.length) throw Error('Select distinct pieces.');
  if (
    choice.mode === 'grain' &&
    (!Number.isFinite(choice.angle) || choice.angle < 0 || choice.angle >= 360)
  )
    throw Error('Enter a direction from 0° to less than 360°.');
  const grain = choice.mode === 'grain';
  const name = (key: string) => original.pieceDisplayNames.get(key) ?? key;
  const affected = new Set<string>();
  let next = edits,
    preview = original;
  const paired = new Set<string>();
  for (const id of ids) {
    try {
      const piece = base.pieces.find((p) => p.pieceId === id);
      if (!piece) throw Error('Missing source piece.');
      const exception = groupException(original, edits, id, grain);
      if (exception) throw Error(exception);
      const initial = layersFor(original, id);
      if (grain ? initial.features?.grain : initial.seam && !initial.pendingCut)
        throw Error('Already defined. Review this piece separately.');
      if (paired.has(id)) continue;
      const previous = next[id] ?? {
        name: base.pieceDisplayNames.get(id) ?? id,
        ...shirtPieceDimensions(piece),
        moves: [],
      };
      const patch =
        choice.mode === 'grain'
          ? { ...previous, grainAngleDeg: choice.angle, importStamp: undefined }
          : pairEdit(base, preview, id, previous, choice);
      const step = stage(id, patch, next, preview);
      const lost = Object.keys(next).find((key) => !step.next[key]);
      if (lost) throw Error('A previous edit on ' + name(lost) + ' would be lost.');
      const changed =
        choice.mode === 'grain'
          ? Object.keys(step.next).filter((k) => step.next[k] !== next[k])
          : checkPairTransaction(base, preview, step.preview, next, step.next, id, choice);
      for (const key of changed) {
        if (edits[key]?.lockMovement) throw Error(name(key) + ' is locked.');
        const mirror = links.some(
          (l) => (l.a === key && l.b === id) || (l.a === id && l.b === key),
        );
        if (mirror) {
          const other = layersFor(original, key);
          if (
            grain
              ? other.features?.grain || groupException(original, edits, key, true)
              : other.seam && !other.pendingCut
          )
            throw Error('Review the existing construction on ' + name(key) + '.');
          paired.add(key);
        }
        affected.add(key);
      }
      preview = step.preview;
      next = step.next;
    } catch (e) {
      throw Error(name(id) + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  for (const key of wanted) if (!affected.has(key)) throw Error('No change on ' + name(key) + '.');
  const changes = [...affected].map((id) => {
    const before = layersFor(original, id),
      after = layersFor(preview, id);
    if (choice.mode === 'grain') {
      if ((wanted.has(id) || paired.has(id)) && !after.features?.grain)
        throw Error('Cannot place the grainline on ' + name(id) + '.');
      if (
        !sameCut(before.cut, after.cut) ||
        !!before.seam !== !!after.seam ||
        (before.seam && after.seam && !sameCut(before.seam, after.seam))
      )
        throw Error('The grain change would move the outline of ' + name(id) + '.');
    } else if (wanted.has(id) || paired.has(id)) {
      checkPairChange(original, preview, id, choice);
    }
    const marks = pairNotches(after, before);
    if (choice.mode === 'grain' && marks.some((m) => m.moved))
      throw Error('The grain change would move a notch on ' + name(id) + '.');
    if (marks.length !== (before.features?.notches.length ?? 0))
      throw Error('Notch count changed on ' + name(id) + '.');
    return {
      id,
      mirror: paired.has(id),
      linked: !wanted.has(id),
      marks: marks.length,
      moved: marks.filter((m) => m.moved).length,
      angle: after.features?.grain?.angleDeg,
    };
  });
  const warnings = checkChangedPieces(original, preview, affected);
  if (
    original.seams.length !== preview.seams.length ||
    original.seams.some((s, i) => s.id !== preview.seams[i]?.id)
  )
    throw Error('A seam would lose its binding.');
  return { original, edits, next, preview, changes, warnings, choice };
}
