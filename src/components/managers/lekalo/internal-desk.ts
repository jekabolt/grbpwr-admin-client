import { z } from 'zod';
import { shirtDartsSchema, type ShirtDart } from './darts';
import type { ShirtFixture } from './fixture';
import {
  filterPatternMarks,
  canLinkPatternMark,
  toPieceFraction,
  fromPieceFraction,
  type PatternMark,
} from './pattern-marks';
import { put, validateInternal, type Marks } from './internal-model';

const id = z.string().min(1);
export const internalPatchSchema = z
  .object({
    put: z.array(
      z.custom<PatternMark>(
        (m) => !!m && typeof m === 'object' && 'id' in m && typeof m.id === 'string',
      ),
    ),
    remove: z.array(id),
    order: z.array(id).optional(),
    darts: shirtDartsSchema.optional(),
    beforeId: id.optional(),
    id: id.optional(),
  })
  .strict();
export type InternalPatch = z.infer<typeof internalPatchSchema>;
export type InternalState = { source: ShirtFixture; marks: Marks; darts: ShirtDart[] };
export function internalPatch(
  base: InternalState,
  marks: Marks,
  darts: ShirtDart[],
  beforeId?: string,
  selected?: string,
): InternalPatch {
  const old = new Map(base.marks.map((m) => [m.id, m]));
  const kept = new Set(marks.map((m) => m.id));
  const updates = marks.filter((m) => old.get(m.id) !== m);
  const remaining = base.marks.filter((m) => kept.has(m.id));
  return {
    put: updates,
    remove: base.marks.filter((m) => !kept.has(m.id)).map((m) => m.id),
    order: put(remaining, ...updates).some((m, i) => m.id !== marks[i]?.id)
      ? marks.map((m) => m.id)
      : undefined,
    darts: base.darts === darts ? undefined : darts,
    beforeId: beforeId || undefined,
    id: selected || undefined,
  };
}
export function replayInternal({ source, marks }: InternalState, patch: InternalPatch) {
  const updates = filterPatternMarks(source, patch.put);
  if (updates.length !== patch.put.length) throw Error('Invalid internal drawing.');
  const removed = new Set(patch.remove);
  let next = put(
    marks.filter((m) => !removed.has(m.id)),
    ...updates,
  );
  if (patch.order) {
    const map = new Map(next.map((m) => [m.id, m]));
    if (patch.order.length !== map.size || patch.order.some((id) => !map.has(id)))
      throw Error('Invalid drawing order.');
    next = patch.order.map((id) => map.get(id)!);
  }
  return validateInternal(source, marks, next);
}

// Stored coordinates use the piece box. A local edge correction must not stretch
// unbound geometry or Bezier handles. Constraints resolve on the new stitch line.
export function rebaseInternal(
  before: ShirtFixture,
  after: ShirtFixture,
  marks: Marks,
  darts: ShirtDart[],
) {
  const prior = new Map(before.pieces.map((p) => [p.pieceId, p]));
  const frames = new Map(
    after.pieces.flatMap((p) => {
      const old = prior.get(p.pieceId);
      if (!old || JSON.stringify(old.cameraMm) === JSON.stringify(p.cameraMm)) return [];
      const a = old.cameraMm,
        b = p.cameraMm;
      const point = (v: { x: number; y: number }) => toPieceFraction(p, fromPieceFraction(old, v));
      const vector = (v: { x: number; y: number } | null) =>
        v && {
          x: (v.x * (a.maxX - a.minX)) / (b.maxX - b.minX),
          y: (v.y * (a.maxY - a.minY)) / (b.maxY - b.minY),
        };
      return [[p.pieceId, { point, vector }] as const];
    }),
  );
  const mapped = marks.map((m) => {
    const frame = frames.get(m.pieceId);
    // Folds, finishes and hardware are derived by their own construction tools.
    if (!frame || !canLinkPatternMark(m) || m.stitchFinish || m.foldAtSeam) return m;
    return {
      ...m,
      points: m.points.map(frame.point),
      tangentFractions: m.tangentFractions?.map(frame.vector),
      incomingTangentFractions: m.incomingTangentFractions?.map(frame.vector),
    };
  });
  const reshaped = darts.map((d) => {
    const frame = frames.get(d.pieceId);
    if (!frame) return d;
    return d.kind === 'edge'
      ? { ...d, tip: frame.point(d.tip) }
      : { ...d, top: frame.point(d.top), bottom: frame.point(d.bottom) };
  });
  return {
    marks: mapped.some((m, i) => m !== marks[i]) ? mapped : marks,
    darts: reshaped.some((d, i) => d !== darts[i]) ? reshaped : darts,
  };
}
