import { dist, pointAt } from 'lib/grade-map/geom';
import type { ContourPlan } from '../contour-review';
import type { ShirtFixture } from '../fixture';
import { notchProjectsBack, notchReferenceSchema, type NotchReference } from '../notch-distance';
import { markPath, toPieceFraction, type PatternMark } from '../pattern-marks';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import type { ContourRuler } from './contour-ruler';

export function rulerReference(
  line: Pick<ContourRuler, 'ids' | 'fromEnd' | 'reading'>,
): NotchReference {
  return notchReferenceSchema.parse({
    edges: [line.ids[0], line.ids.at(-1)],
    distance: {
      from: line.fromEnd ? 'end' : 'start',
      mm: line.reading.mm,
      stitching: line.reading.stitching || undefined,
    },
  });
}

export function measuredNotch(
  fixture: ShirtFixture,
  pieceId: string,
  at: import('../fixture').ShirtPoint,
  reference: NotchReference,
  id: string,
): PatternMark {
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
  if (!piece) throw Error('Select the pattern piece again.');
  const mark: PatternMark = {
    id,
    mode: 'notch',
    pieceId,
    edges: reference.edges,
    notchDistance: reference.distance,
    points: [toPieceFraction(piece, at)],
  };
  const position = markPath(fixture, mark)[0];
  if (!position || dist(position, at) > 1e-5)
    throw Error('The measured line changed. Check the notch again.');
  return mark;
}

// Check the first outward intersection on the entire piece as well as the
// return station on this particular stitching run. Another edge can intervene.
export function rulerNotchIssue(
  fixture: ShirtFixture,
  id: string,
  line: ContourRuler,
  movingId?: string,
) {
  const at = line.notchAt;
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  if (!at || !piece)
    return line.reading.stitching && line.notchMiss >= 0.1
      ? 'Notch would shift by ' + Number(line.notchMiss.toFixed(2)) + ' mm on the stitching.'
      : 'Cannot place the notch here. Try a nearby distance or measure on the cut.';
  if (line.reading.stitching) {
    const cut = piece.contours[0].vertices.map((v) => v.pointMm);
    const sewing = shirtStitchingContour(fixture, id);
    const section = line.stitch;
    if (
      !sewing ||
      !section ||
      !notchProjectsBack(
        cut,
        sewing,
        at,
        pointAt(section, line.fromEnd ? section.total - line.reading.mm : line.reading.mm),
      )
    )
      return 'The notch would miss the measured point. Try a nearby distance or measure on the cut.';
  }
  if (
    shirtConstructionFeatures(fixture, id)?.notches.some(
      (n) => (!movingId || n.markId !== movingId) && dist(n.at, at) <= 0.05,
    )
  )
    return 'There is already a notch here.';
}

// Build with the same operation as Edit contour. The returned stroke is the
// resolved mark after allowances, never an approximate perpendicular glyph.
export function prepareRulerNotch(
  root: ContourPlan,
  id: string,
  line: ContourRuler,
  markId: string,
) {
  const issue = rulerNotchIssue(root.candidate, id, line);
  if (issue || !line.notchAt) throw Error(issue ?? 'Measure the line again.');
  const at = line.notchAt;
  const candidate = root.operate?.(id, {
    kind: 'notch',
    at,
    id: markId,
    reference: rulerReference(line),
  })?.candidate;
  const marks = candidate?.authoredPatternMarks;
  const notch =
    candidate && shirtConstructionFeatures(candidate, id)?.notches.find((n) => n.markId === markId);
  if (
    !marks ||
    !notch ||
    dist(notch.at, at) > 1e-5 ||
    !marks.some((m) => m.id === markId && m.mode === 'notch' && m.pieceId === id)
  )
    throw Error('The cut changed. Measure this line again.');
  return { marks, stroke: notch.seg };
}
