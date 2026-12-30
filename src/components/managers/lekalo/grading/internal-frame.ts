import type { ShirtFixture, ShirtPoint } from '../fixture';
import { dist, pathOf } from 'lib/grade-map/geom';
import { applyShirtDarts, type ShirtDart } from '../darts';
import { assertInternalGeometry } from '../internal-drawing';
import { boundaryReferencePath } from '../point-line-binding';
import {
  canLinkPatternMark,
  fromPieceFraction,
  markPath,
  patternBindingReference,
  patternMarkControls,
  patternReferences,
  toPieceFraction,
  type PatternMark,
} from '../pattern-marks';

// The project size can be edited after another size becomes the grade base.
// Marks in the ordinary editor use box fractions, unlike the mm grade rows.
// Re-express their unbound controls in the new frame before resolving links.
export function preserveGradeDrawing(
  before: ShirtFixture,
  after: ShirtFixture,
  marks: readonly PatternMark[],
  darts: ShirtDart[],
  locate?: (mark?: PatternMark) => void,
) {
  const prior = new Map(before.pieces.map((p) => [p.pieceId, p]));
  const affected = new Set<string>();
  const frames = new Map(
    after.pieces.flatMap((piece) => {
      const old = prior.get(piece.pieceId);
      if (!old || old === piece) return [];
      const a = old.cameraMm,
        b = piece.cameraMm;
      const changed =
        a.minX !== b.minX || a.minY !== b.minY || a.maxX !== b.maxX || a.maxY !== b.maxY;
      const vertices = piece.contours[0].vertices;
      const original = old.contours[0].vertices;
      if (
        changed ||
        vertices.length !== original.length ||
        vertices.some(
          (v, i) =>
            v.vertexId !== original[i].vertexId ||
            v.pointMm.x !== original[i].pointMm.x ||
            v.pointMm.y !== original[i].pointMm.y,
        )
      )
        affected.add(piece.pieceId);
      if (!changed) return [];
      const sx = (a.maxX - a.minX) / (b.maxX - b.minX),
        sy = (a.maxY - a.minY) / (b.maxY - b.minY);
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0)
        throw new Error('Review the cut dimensions before grading.');
      const point = (v: { x: number; y: number }) =>
        toPieceFraction(piece, fromPieceFraction(old, v));
      const handles = (values: PatternMark['tangentFractions']) =>
        values?.map((v) => v && { x: v.x * sx, y: v.y * sy });
      return [[piece.pieceId, { point, handles }] as const];
    }),
  );
  // The stitch path lives on the table projection. Changing only the allowance
  // can shorten it without changing a single cut vertex or the piece frame.
  for (const mark of marks) {
    const { pieceId } = mark;
    if (affected.has(pieceId)) continue;
    for (const reference of patternReferences(mark)) {
      if (reference.kind === 'internal') {
        const a = patternBindingReference(before, pieceId, reference);
        const b = patternBindingReference(after, pieceId, reference);
        if (
          !a ||
          !b ||
          a.points.length !== b.points.length ||
          a.points.some((p, i) => p.x !== b.points[i]?.x || p.y !== b.points[i]?.y)
        ) {
          affected.add(pieceId);
          break;
        }
        continue;
      }
      if (reference.kind !== 'boundary' || reference.role !== 'sewing-boundary') continue;
      const a = boundaryReferencePath(before, pieceId, reference);
      const b = boundaryReferencePath(after, pieceId, reference);
      if (
        !a ||
        !b ||
        a.insideSign !== b.insideSign ||
        a?.points.length !== b?.points.length ||
        a?.points.some((p, i) => p.x !== b?.points[i]?.x || p.y !== b?.points[i]?.y)
      ) {
        affected.add(pieceId);
        break;
      }
    }
  }
  // A stitching change can invalidate a notch without touching the cut.
  // Never commit a previously visible fixed notch as an empty stroke.
  for (const mark of marks) {
    if (!mark.notchDistance || mark.mode !== 'notch') continue;
    if (markPath(after, mark).length || !markPath(before, mark).length) continue;
    locate?.(mark);
    const name = after.pieceDisplayNames.get(mark.pieceId) ?? 'This piece';
    const line = mark.notchDistance.stitching ? 'stitching' : 'cut';
    throw Error(
      name +
        ' · Check the notch at ' +
        mark.notchDistance.mm +
        ' mm. The new ' +
        line +
        ' cannot hold it.',
    );
  }
  if (!affected.size) return { marks, darts };
  const drawn = (m: PatternMark) =>
    affected.has(m.pieceId) &&
    (canLinkPatternMark(m) || m.internalRecipe?.kind === 'pleat') &&
    !m.stitchFinish &&
    !m.foldAtSeam;
  const lines = marks.map((m) => {
    const frame = frames.get(m.pieceId);
    if (!frame || !drawn(m)) return m;
    return {
      ...m,
      points: m.points.map(frame.point),
      tangentFractions: frame.handles(m.tangentFractions),
      incomingTangentFractions: frame.handles(m.incomingTangentFractions),
    };
  });
  const next = { ...after, authoredPatternMarks: lines };
  for (const line of lines) {
    if (!drawn(line)) continue;
    locate?.(line);
    const lost = patternMarkControls(next, line).results.find((r) => !r.geometry);
    if (lost) {
      const { reference, station } = lost.binding;
      const edge =
        reference.kind !== 'boundary'
          ? 'internal line'
          : reference.role === 'sewing-boundary'
            ? 'stitching line'
            : 'cut edge';
      const name =
        next.pieceDisplayNames.get(line.pieceId) ??
        next.panelLayout?.labels?.[line.pieceId] ??
        'This piece';
      if (lost.binding.level)
        throw Error(
          name + ' · Check both guides. The chosen height must cross the first line once.',
        );
      const source = patternBindingReference(next, line.pieceId, reference);
      const length = source && pathOf(source.points, false)?.total;
      if (length !== undefined && station.unit === 'mm' && station.value > length) {
        const mm = (value: number) => Number(value.toFixed(2)) + ' mm';
        throw new Error(
          name +
            ' · The point is ' +
            mm(station.value) +
            (lost.binding.fromEnd ? ' from the end. The new ' : ' from the start. The new ') +
            edge +
            ' is only ' +
            mm(length) +
            ' long.',
        );
      }
      throw new Error(name + ' · Select the ' + edge + ' again for the attached point.');
    }
    assertInternalGeometry(next, line, markPath(next, line));
  }
  locate?.();
  const reshaped = darts.map((d) => {
    const frame = frames.get(d.pieceId);
    if (!frame) return d;
    return d.kind === 'edge'
      ? { ...d, tip: frame.point(d.tip) }
      : { ...d, top: frame.point(d.top), bottom: frame.point(d.bottom) };
  });
  applyShirtDarts(
    next,
    reshaped.filter((d) => affected.has(d.pieceId)),
    true,
  );
  return {
    marks: lines.some((m, i) => m !== marks[i]) ? lines : marks,
    darts: reshaped.some((d, i) => d !== darts[i]) ? reshaped : darts,
  };
}

export type DrawingChange = {
  id: string;
  pieceId: string;
  before: readonly ShirtPoint[];
  after: readonly ShirtPoint[];
  distance: number;
};

// Use the same re-framing and anchor resolution as Apply. The previous
// drawing stays available even if a shorter edge loses a linked point.
export function reviewGradeDrawing(
  before: ShirtFixture,
  after: ShirtFixture,
  marks: readonly PatternMark[],
  darts: ShirtDart[],
): {
  changes: DrawingChange[];
  error?: string;
} {
  const changes: DrawingChange[] = [];
  const original = { ...before, authoredPatternMarks: marks };
  const prior = new Map(marks.map((m) => [m.id, m]));
  let current: PatternMark | undefined;
  let next;
  try {
    next = preserveGradeDrawing(before, after, marks, darts, (m) => {
      current = m;
    });
  } catch (e) {
    const old = current && prior.get(current.id);
    if (old)
      changes.push({
        id: old.id,
        pieceId: old.pieceId,
        before: markPath(original, old),
        after: [],
        distance: 0,
      });
    return { changes, error: e instanceof Error ? e.message : 'Check the internal drawing.' };
  }
  const candidate = { ...after, authoredPatternMarks: next.marks };
  for (const mark of next.marks) {
    if (!patternReferences(mark).length) continue;
    const old = prior.get(mark.id);
    if (!old) continue;
    const from = markPath(original, old),
      to = markPath(candidate, mark);
    const distance = to.reduce((d, p, i) => Math.max(d, from[i] ? dist(p, from[i]) : 0), 0);
    if (distance < 0.001 && from.length === to.length) continue;
    changes.push({ id: mark.id, pieceId: mark.pieceId, before: from, after: to, distance });
  }
  return { changes };
}
