import type { ShirtPoint } from '../fixture';
import { assertGradeOutline } from './contour';
import { previewGradeEdit, type GradeEditPreview, type PieceGrading } from './operations';
import { gradeFrame, type GradeStack } from './stack';

// Each point contributes its displacement field on the same frozen outline.
// Validate the sum, since an intermediate individual move need not form a
// viable pattern when both ends of a span move together.
export function compoundMove(
  model: PieceGrading,
  pointId: string,
  targets: string[],
  stack?: GradeStack,
) {
  const affected = new Map<string, string[]>(),
    changes = new Map<string, readonly ShirtPoint[]>();
  const result: GradeEditPreview = { model, pointId, targets, pieces: [], changes, affected };
  function set(id: string, size: string, value: ShirtPoint, rigidNeighbor?: string) {
    const edit = previewGradeEdit(
      model,
      id,
      { size, mode: 'base', scope: 'only', value },
      stack,
      rigidNeighbor,
    );
    result.pieces = edit.pieces;
    const moved = edit.changes.get(size);
    if (!moved) return;
    const ring = model.rings.get(size)!;
    const prior = changes.get(size);
    const ids = affected.get(size) ?? [];
    if (ids.includes(id)) throw new Error('Review duplicate point ' + id + '.');
    changes.set(
      size,
      prior
        ? prior.map((p, i) => ({
            x: p.x + (moved[i].x - ring.outline[i].x),
            y: p.y + (moved[i].y - ring.outline[i].y),
          }))
        : moved,
    );
    affected.set(size, [...ids, id]);
  }
  function finish() {
    for (const [size, outline] of changes) {
      const ring = model.rings.get(size)!;
      assertGradeOutline(outline, ring.outline);
      if (stack && !gradeFrame(stack, model.rings.get(model.sheet.base)!, ring))
        throw new Error('Reset Stack or match points on ' + size + '.');
    }
    return result;
  }
  return { set, finish };
}
