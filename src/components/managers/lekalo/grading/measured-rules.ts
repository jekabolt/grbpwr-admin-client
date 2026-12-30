import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture } from '../fixture';
import { gradeSheetSchema, saveGradeSheet } from './document';
import { gradeArtwork } from './layers';
import { markOverlay, markRef } from './marks';
import { sameNotch } from './notches';
import type { PieceGrading } from './operations';
import { gradeScene } from './view';
import { sameLine } from './internal';

// Moving a link on the working piece must not move existing exceptions.
// Refresh every affected witness, including drawings following this one.
export function keepGradedLines(
  model: PieceGrading,
  before: ShirtFixture,
  after: ShirtFixture,
  projected = model,
) {
  const { workspace, sheet } = projected;
  const { marks, pieceId } = sheet;
  if (!marks?.some((m) => m.kind === 'internal')) return workspace;
  const source = sheet.projectSize ?? sheet.base;
  const lines = (s: typeof sheet) => s.marks?.filter((m) => m.kind === 'internal');
  if (
    model.sheet.pieceId !== pieceId ||
    source !== (model.sheet.projectSize ?? model.sheet.base) ||
    JSON.stringify(lines(model.sheet)) !== JSON.stringify(lines(sheet))
  )
    throw Error('Review the internal lines before applying this contour.');
  const scene = gradeScene(model);
  const from = gradeArtwork(before, pieceId, source);
  const to = gradeArtwork(after, pieceId, source);
  const previous = markOverlay(scene, from, lines(sheet));
  const changed = new Set<string>();
  const updated = marks.map((rule) => {
    if (rule.kind !== 'internal') return rule;
    const { size, placement } = rule;
    const index = rule.from.index;
    const old = from.get(source)?.features?.internal[index];
    const next = to.get(source)?.features?.internal[index];
    if (!old || !next) throw Error('Check the internal lines in ' + size + '.');
    const ref = markRef(to.get(source), 'internal', index);
    if (sameLine(ref.line, rule.from.line)) return rule;
    if (sheet.locked.includes(size) || model.sheet.locked.includes(size))
      throw Error('Unlock ' + size + ' before moving this linked line.');
    if (
      size === sheet.base ||
      model.stale.has(size) ||
      model.stale.has(source) ||
      projected.stale.has(size) ||
      projected.stale.has(source) ||
      previous.errors.has(rule) ||
      rule.dart ||
      rule.pleat ||
      rule.from.line?.allowance ||
      !('authoredMarkId' in old) ||
      typeof old.authoredMarkId !== 'string' ||
      !('authoredMarkId' in next) ||
      old.authoredMarkId !== next.authoredMarkId
    )
      throw Error('Review the linked line in ' + size + ' before moving it.');
    changed.add(size);
    const offset =
      placement.mode === 'xy'
        ? {
            x: placement.offset.x + rule.from.at.x - ref.at.x,
            y: placement.offset.y + rule.from.at.y - ref.at.y,
          }
        : undefined;
    return {
      ...rule,
      from: ref,
      placement: placement.mode === 'xy' && offset ? { ...placement, offset } : placement,
    };
  });
  if (!changed.size) return workspace;
  const saved = gradeSheetSchema.parse({ ...sheet, marks: updated });
  const result = markOverlay(gradeScene(projected), to, lines(saved));
  for (const size of changed) {
    const a = previous.artwork.get(size)?.features?.internal;
    const b = result.artwork.get(size)?.features?.internal;
    if (
      !a ||
      !b ||
      a.length !== b.length ||
      [...previous.errors.keys(), ...result.errors.keys()].some(
        (m) => m.size === size && m.kind === 'internal',
      ) ||
      a.some(
        (m, i) =>
          m.closed !== b[i]!.closed ||
          m.pts.length !== b[i]!.pts.length ||
          m.pts.some((q, j) => dist(q, b[i]!.pts[j]!) > 1e-6),
      )
    )
      throw Error('This change would alter the drawing in ' + size + '. Check its rule first.');
  }
  return saveGradeSheet(workspace, saved);
}

// Moving an authored notch on the working piece is a local edit. Rules
// witness the full original stroke, not just its ID. Refresh that witness
// without moving the destination, including for relative XY placements.
export function keepGradedNotches(
  model: PieceGrading,
  before: ShirtFixture,
  after: ShirtFixture,
  id: string,
) {
  return keepContourNotches(model, before, model, after, id);
}

// A contour change can move several source strokes together. Resolve them
// against the same snapshot, then check the new tangents on the saved cut.
export function keepContourNotches(
  model: PieceGrading,
  before: ShirtFixture,
  projected: PieceGrading,
  after: ShirtFixture,
  id?: string,
) {
  const { sheet } = model;
  const { workspace, sheet: target } = projected;
  const { marks, pieceId } = sheet;
  if (!marks?.some((m) => m.kind === 'notches')) return workspace;
  const source = sheet.projectSize ?? sheet.base;
  if (
    pieceId !== target.pieceId ||
    source !== (target.projectSize ?? target.base) ||
    JSON.stringify(marks) !== JSON.stringify(target.marks)
  )
    throw Error('Review the notch rules before changing this contour.');
  const from = gradeArtwork(before, pieceId, source);
  const originals = from.get(source)?.features?.notches ?? [];
  const index = id ? originals.findIndex((n) => n.markId === id) : -1;
  if (id && index < 0) throw Error('Select the notch again.');
  const related = marks.filter(
    (m) => m.kind === 'notches' && (!id || m.from.markId === id || m.from.index === index),
  );
  if (!related.length) return workspace;
  const to = gradeArtwork(after, pieceId, source);
  const revised = to.get(source)?.features?.notches ?? [];
  const previous = markOverlay(gradeScene(model), from);
  const sizes = new Set(related.map((m) => m.size));
  const updated = marks.map((rule) => {
    if (!related.includes(rule)) return rule;
    const { size, placement } = rule;
    const ref = markRef(to.get(source), 'notches', rule.from.index);
    if (previous.errors.has(rule))
      throw Error('Review the linked notch in ' + size + ' before moving this one.');
    if (
      ref.markId === rule.from.markId &&
      sameNotch(ref, rule.from) &&
      dist(ref.at, rule.from.at) <= 1e-6 &&
      (!ref.segment ||
        ref.segment.every((p, i) => rule.from.segment && dist(p, rule.from.segment[i]!) <= 1e-6))
    )
      return rule;
    if (target.locked.includes(size) || sheet.locked.includes(size))
      throw Error('Unlock ' + size + ' to update the linked notch.');
    if (
      size === source ||
      size === sheet.base ||
      model.stale.has(size) ||
      projected.stale.has(size) ||
      !ref.markId ||
      ref.markId !== rule.from.markId ||
      ref.notchGroup ||
      (id && (ref.markId !== id || rule.from.index !== index)) ||
      originals.filter((n) => n.markId === ref.markId).length !== 1 ||
      revised.filter((n) => n.markId === ref.markId).length !== 1
    )
      throw Error('Review the linked notch in ' + size + ' before moving this one.');
    const at = previous.review.get(rule)?.at;
    if (!at) throw Error('Check the notch in ' + size + '.');
    return {
      ...rule,
      from: ref,
      placement:
        placement.mode === 'xy'
          ? { ...placement, offset: { x: at.x - ref.at.x, y: at.y - ref.at.y } }
          : placement,
    };
  });
  const changed = updated.some((rule, i) => rule !== marks[i]);
  const next = changed ? gradeSheetSchema.parse({ ...target, marks: updated }) : target;
  const result = markOverlay(gradeScene(projected), to, next.marks);
  for (const size of sizes) {
    const a = previous.artwork.get(size)?.features?.notches;
    const b = result.artwork.get(size)?.features?.notches;
    if (
      !a ||
      !b ||
      a.length !== b.length ||
      [...previous.errors.keys(), ...result.errors.keys()].some(
        (m) => m.size === size && m.kind === 'notches',
      ) ||
      a.some((n, i) => {
        const q = b[i]!;
        return (
          q.markId !== n.markId ||
          dist(n.at, q.at) > 1e-6 ||
          n.seg.some((p, j) => dist(p, q.seg[j]!) > 1e-6) ||
          (n.seamSourceAt && q.seamSourceAt
            ? dist(n.seamSourceAt, q.seamSourceAt) > 1e-6
            : n.seamSourceAt !== q.seamSourceAt)
        );
      })
    )
      throw Error('Moving this notch would change ' + size + '. Check its notch rule.');
  }
  return changed ? saveGradeSheet(workspace, next) : workspace;
}
