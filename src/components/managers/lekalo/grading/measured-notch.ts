import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture } from '../fixture';
import { markPath, type PatternMark } from '../pattern-marks';
import { shirtConstructionFeatures } from '../sewing';
import { contourRuler, type ContourRuler } from './contour-ruler';
import { alongRun, type RulerOrigin } from './front-ruler';
import type { PieceGrading } from './operations';
import { measuredNotch, rulerNotchIssue, rulerReference } from './ruler-notch';

function single(fixture: ShirtFixture, pieceId: string, id: string) {
  const marks = fixture.authoredPatternMarks?.filter((m) => m.id === id);
  const mark = marks?.length === 1 ? marks[0] : undefined;
  if (mark?.mode !== 'notch' || mark.pieceId !== pieceId || !mark.notchDistance || !mark.edges)
    return;
  const hits = shirtConstructionFeatures(fixture, pieceId)?.notches.filter((n) => n.markId === id);
  const hit = hits?.length === 1 ? hits[0] : undefined;
  if (!hit || hit.authoredGroup || hit.origin !== 'operator') return;
  return { mark, saved: mark.notchDistance, edges: mark.edges, at: hit.at };
}

// Resolve by the saved two corners and direction, even when the user has
// found the notch by measuring from the *other* end or along another line.
export function openMeasuredNotch(
  model: PieceGrading,
  fixture: ShirtFixture,
  origins: RulerOrigin[],
  id: string,
) {
  const { pieceId, projectSize, base } = model.sheet;
  const size = projectSize ?? base;
  const current = single(fixture, pieceId, id);
  if (!current || model.stale.has(size)) return;
  const { mark, saved, edges, at } = current;
  const start = edges[saved.from === 'end' ? 1 : 0];
  const bindings = model.rings.get(size)?.bindings;
  const starts = origins.filter((o) => bindings?.get(o.id) === start);
  if (starts.length !== 1) return;
  const origin = starts[0]!;
  const matches = (['before', 'after'] as const).flatMap((side) => {
    const path = saved.stitching ? origin[side].sewing : origin[side].cut;
    if (!path) return [];
    try {
      const reading = { mm: saved.mm, side, stitching: !!saved.stitching };
      const trace = alongRun(path, saved.mm);
      const line = contourRuler(model, fixture, size, origins, origin, reading, trace.at);
      if (
        !line.notchAt ||
        dist(line.notchAt, at) > 1e-5 ||
        line.ids[0] !== edges[0] ||
        line.ids.at(-1) !== edges[1] ||
        line.fromEnd !== (saved.from === 'end')
      )
        return [];
      return [{ mark, origin: origin.id, start: origin.name, trace: trace.points, ...reading }];
    } catch {
      // The adjacent route need not be linked or long enough.
      return [];
    }
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export type MeasuredSelection = NonNullable<ReturnType<typeof openMeasuredNotch>>;

export function notchAtReading(fixture: ShirtFixture, pieceId: string, line: ContourRuler) {
  const at = line.notchAt;
  if (!at) return;
  const hits = shirtConstructionFeatures(fixture, pieceId)?.notches.filter(
    (n) => dist(n.at, at) <= 0.05,
  );
  if (hits?.length === 1) return hits[0]?.markId;
}

export function moveMeasuredNotch(
  fixture: ShirtFixture,
  pieceId: string,
  original: PatternMark,
  line: ContourRuler,
) {
  const current = single(fixture, pieceId, original.id);
  if (!current || JSON.stringify(current.mark) !== JSON.stringify(original))
    throw Error('The notch changed. Select it again.');
  const { edges, saved, mark } = current;
  const reference = rulerReference(line);
  if (
    reference.edges[0] !== edges[0] ||
    reference.edges[1] !== edges[1] ||
    saved.from !== reference.distance.from ||
    !!saved.stitching !== line.reading.stitching
  )
    throw Error('Check the starting corner and line of this notch.');
  const issue = rulerNotchIssue(fixture, pieceId, line, mark.id);
  if (issue || !line.notchAt) throw Error(issue ?? 'Check the notch position.');
  const updated = { ...mark, ...measuredNotch(fixture, pieceId, line.notchAt, reference, mark.id) };
  delete updated.edgeFraction;
  const stroke = markPath(fixture, updated);
  if (stroke.length !== 2 || dist(stroke[0]!, line.notchAt) > 1e-5)
    throw Error('Check the new notch position.');
  return { updated, stroke: [stroke[0]!, stroke[1]!] as const };
}
