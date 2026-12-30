import { z } from 'zod';
import { dist, pathOf } from 'lib/grade-map/geom';
import { uniqueStation } from './guide-station';
import type { ShirtFixture } from '../fixture';
import { assertInternalGeometry } from '../internal-drawing';
import { linkedDrawingPreview, prepareDrawingEdit } from '../linked-drawing';
import { canPositionMark, markPath, patternMarkControls, type PatternMark } from '../pattern-marks';
import {
  boundaryReferencePath,
  pointLineBindingSchema,
  resolvePointLineBinding,
  resolveAtHeight,
  type BoundaryReference,
  type PointLineBinding,
} from '../point-line-binding';
import { stationOrigin } from './front-landmarks';

// The original binding guards replay. Only a verified cut / stitch pair
// on the same seam can change the reference of this corner.
export const edgePositionSchema = z
  .object({
    piece: z.string().min(1),
    id: z.string().min(1),
    before: pointLineBindingSchema,
    opposite: z
      .object({ from: z.string().min(1).max(256), to: z.string().min(1).max(256) })
      .strict()
      .optional(),
    end: z.boolean(),
    along: z.number().finite(),
    inset: z.number().finite().min(0).max(1000),
  })
  .strict();
export type EdgePosition = z.infer<typeof edgePositionSchema>;

type Edge = ReturnType<typeof import('./seam-offset').seamEdges>[number];

export function oppositeGuide(edge: Edge, reference: PointLineBinding['reference']) {
  if (reference.kind !== 'boundary' || !edge.stitch) return;
  const stitch = reference.role === 'sewing-boundary';
  const from = stitch ? edge.stitch : edge.cut;
  if (from[0].vertexId !== reference.from || from.at(-1)!.vertexId !== reference.to) return;
  const to = stitch ? edge.cut : edge.stitch;
  return { from: to[0].vertexId, to: to.at(-1)!.vertexId };
}

function otherReference(
  ref: BoundaryReference,
  ends: NonNullable<EdgePosition['opposite']>,
): BoundaryReference {
  return {
    kind: 'boundary',
    role: ref.role === 'sewing-boundary' ? 'cut-boundary' : 'sewing-boundary',
    ...ends,
  };
}

export function positionAnchor(fixture: ShirtFixture, piece: string, id: string, edge?: Edge) {
  const marks = fixture.authoredPatternMarks ?? [];
  const matches = marks.filter((m) => m.id === id);
  const mark = matches[0];
  if (
    matches.length !== 1 ||
    !mark ||
    mark.pieceId !== piece ||
    !canPositionMark(mark) ||
    mark.stationPair ||
    mark.selectionGroup ||
    mark.foldAtSeam ||
    mark.stitchFinish ||
    mark.mode !== 'polygon' ||
    mark.pointBindings?.length !== 1
  )
    return;
  const before = mark.pointBindings[0];
  if (!before.translate || before.direction || before.reference.kind !== 'boundary') return;
  const geometry = patternMarkControls(fixture, mark).results[0]?.geometry;
  const rail = boundaryReferencePath(fixture, piece, before.reference);
  if (!geometry || !rail?.insideSign) return;
  const level = before.level;
  const guide = level?.reference;
  const guideName =
    guide?.kind === 'mark' ? marks.find((m) => m.id === guide.markId)?.text?.trim() : undefined;
  if (level && (!guideName || !before.offsetMm)) return;
  const end = !!before.fromEnd;
  const { lengthMm, stationMm } = geometry;
  const along = level?.dropMm ?? (end ? lengthMm - stationMm : stationMm);
  const origin = (reverse: boolean, reference = before.reference) =>
    stationOrigin(fixture, piece, { ...before, reference, fromEnd: reverse ? true : undefined })
      ?.from ?? (reverse ? 'End' : 'Start');
  const opposite = edge?.piece === piece && oppositeGuide(edge, before.reference);
  const second = opposite && otherReference(before.reference, opposite);
  const other = second && boundaryReferencePath(fixture, piece, second);
  const path = other && pathOf(other.points, false);
  const sign = Math.sign(before.offsetMm) || rail.insideSign;
  return {
    mark,
    edit: { id, piece, before, end, along, inset: Math.abs(before.offsetMm) } as EdgePosition,
    sign,
    rail,
    geometry,
    alternative:
      second && opposite && other && other.insideSign && path
        ? {
            opposite,
            rail: other,
            lengthMm: path.total,
            path,
            reverse: !level && rail.insideSign !== other.insideSign,
            origin: (end: boolean) => origin(end, second),
            boundary: second.role === 'cut-boundary' ? 'cut' : 'stitching',
          }
        : undefined,
    lengthMm,
    boundary: before.reference.role === 'sewing-boundary' ? 'stitching' : 'cut',
    guideName,
    origin,
  };
}
export type PositionAnchor = NonNullable<ReturnType<typeof positionAnchor>>;

// Keep measured millimetres even for a fractional station. A ratio is
// recalculated against the new path only when producing the edited binding.
export function switchGuide(
  anchor: PositionAnchor,
  edit: EdgePosition,
  keep: 'corner' | 'distances',
): EdgePosition {
  const other = anchor.alternative;
  if (!other) throw Error('Check the cut and stitching for this seam.');
  const source = edit.opposite ? other : anchor;
  const next = edit.opposite ? anchor : other;
  const end = other.reverse ? !edit.end : edit.end;
  const result = { ...edit, opposite: edit.opposite ? undefined : other.opposite, end };
  if (keep === 'distances') return result;
  const level = anchor.geometry.level;
  const sign = anchor.sign;
  const offset = (edit: EdgePosition) =>
    edit.inset * sign * (edit.opposite && other.reverse ? -1 : 1);
  const locate = (guide: typeof source, entry: EdgePosition) =>
    level
      ? resolveAtHeight(guide.rail, level.at.y - entry.along, offset(entry))
      : resolvePointLineBinding(guide.rail, {
          station: { unit: 'mm', value: entry.along },
          fromEnd: entry.end || undefined,
          offsetMm: offset(entry),
        });
  const point = locate(source, edit)?.target;
  const failure = 'Cannot keep this corner in place. Check the distances.';
  if (!point) throw Error(failure);
  if (level) {
    const row = resolveAtHeight(next.rail, point.y, 0);
    if (!row) throw Error(failure);
    result.inset = Math.abs(row.base.x - point.x);
  } else {
    const path = edit.opposite ? pathOf(anchor.rail.points, false)! : other.path;
    const { s, d } = uniqueStation(path, point);
    result.along = end ? path.total - s : s;
    result.inset = d;
  }
  const resolved = locate(next, result);
  if (!resolved || dist(point, resolved.target) > 1e-6) throw Error(failure);
  return result;
}

export function placeDrawing(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  piece: string,
  positions: readonly EdgePosition[],
) {
  let updated = marks;
  for (const entry of positions) {
    const parsed = edgePositionSchema.safeParse(entry);
    if (!parsed.success) throw Error('Check the anchor distances.');
    const { id, before, along, inset, end, opposite } = parsed.data;
    const drawing = { ...fixture, authoredPatternMarks: updated };
    const anchor = positionAnchor(drawing, piece, id);
    if (
      !anchor ||
      entry.piece !== piece ||
      JSON.stringify(pointLineBindingSchema.parse(anchor.edit.before)) !== JSON.stringify(before)
    )
      throw Error('The anchor changed. Select the shape again.');
    const { mark } = anchor;
    if (before.reference.kind !== 'boundary') throw Error('Check the edge.');
    const reference = opposite ? otherReference(before.reference, opposite) : before.reference;
    const rail = opposite ? boundaryReferencePath(drawing, piece, reference) : anchor.rail;
    const lengthMm = rail && pathOf(rail.points, false)?.total;
    if (!rail?.insideSign || !lengthMm) throw Error('Check the edge.');
    const sign =
      !before.level && rail.insideSign !== anchor.rail.insideSign ? -anchor.sign : anchor.sign;
    if (!before.level && (along < 0 || along > lengthMm))
      throw Error('Choose a distance along the edge up to ' + Number(lengthMm.toFixed(2)) + ' mm.');
    if (before.level && (end !== anchor.edit.end || !inset)) throw Error('Check both guides.');
    const next = pointLineBindingSchema.safeParse({
      ...before,
      reference,
      offsetMm: sign * inset,
      ...(before.level
        ? { level: { ...before.level, dropMm: along } }
        : {
            fromEnd: end ? true : undefined,
            station:
              before.station.unit === 'ratio'
                ? { unit: 'ratio', value: along / lengthMm }
                : { unit: 'mm', value: along },
          }),
    });
    if (!next.success) throw Error('Check the anchor distances.');
    const moved = { ...mark, pointBindings: [next.data] };
    const changes = updated.map((m) => (m === mark ? moved : m));
    const candidate = { ...drawing, authoredPatternMarks: changes };
    if (!patternMarkControls(candidate, moved).results[0]?.geometry)
      throw Error('Check the position on the selected guide.');
    assertInternalGeometry(candidate, moved, markPath(candidate, moved));
    linkedDrawingPreview(drawing, updated, moved);
    updated = prepareDrawingEdit(drawing, updated, changes);
  }
  return updated;
}
