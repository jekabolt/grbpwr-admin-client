import { v4 as uuidv4 } from 'uuid';
import { dist, pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import { cutOnFoldMirrorsSeam, shirtCutOnFold } from './cut-on-fold';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { SewingPathStation } from './pair-sewing-paths';
import { seamChains } from './seam-chain';
import { seamSpanBetweenPositions } from './seam-span';
import { previewShirtStitchingSide, resolveSide, seamSpansOverlap, type ShirtCustomSeam, type ShirtSeamSpan } from './sewing';

type Ends = readonly [SewingPathStation, SewingPathStation];
type Section = { a: Ends; b: Ends };
type SpanChains = readonly [readonly ShirtSeamSpan[], readonly ShirtSeamSpan[]];
export const maxSpansPerSewingSide = 16;

export function resolveProportionalSeam(
  fixture: ShirtFixture,
  [a, b]: SpanChains,
  direction: ShirtSeam['direction'],
  stitchOn: 'sewing' | 'cut' = 'sewing',
): ShirtSeam {
  if (!a.length || !b.length) throw new Error('Choose at least one edge on each side.');
  if (a.length > maxSpansPerSewingSide || b.length > maxSpansPerSewingSide)
    throw new Error('Choose up to 16 edges per side.');
  const [sideA, ...sideATail] = a.map((span) => resolveSide(fixture, span));
  const [sideB, ...sideBTail] = b.map((span) => resolveSide(fixture, span));
  const spans = [sideA!, ...sideATail, sideB!, ...sideBTail];
  if (spans.some((span, i) => spans.slice(0, i).some((other) => seamSpansOverlap(span, other))))
    throw new Error('The sewing sides cannot include an overlapping section.');
  return {
    id: 'preview', name: 'Multi-edge sewing', operationNumber: 10, direction, stitchOn, proportional: true,
    sideA: sideA!, sideATail, sideB: sideB!, sideBTail,
  };
}

/** Ask the fitting matcher for just the endpoints at which either side changes edge. */
export function proportionalSewingPlan(fixture: ShirtFixture, seam: ShirtSeam) {
  const plan = pairShirtPatternSeam(fixture, seam, Number.MAX_SAFE_INTEGER, seam.stitchOn ?? 'sewing', false);
  if (plan.status === 'ambiguous') throw new Error(plan.message);
  const sections: Section[] = [];
  for (let i = 0; i + 1 < plan.pairs.length; i += 2) {
    const first = plan.pairs[i]!;
    const last = plan.pairs[i + 1]!;
    sections.push({ a: [first.a, last.a], b: [first.b, last.b] });
  }
  const lengthsMm = plan.chainMetrics.lengthsM.map((length) => length * 1000) as [number, number];
  return { sections, lengthsMm, ratio: lengthsMm[1] / lengthsMm[0] };
}

function cutDistanceAtSewingStation(cut: Path, sewing: Path, arcMm: number) {
  if (arcMm < 1e-6) return 0;
  if (arcMm > sewing.total - 1e-6) return cut.total;
  if (sewing === cut) return arcMm;
  let low = 0;
  let high = cut.total;
  for (let i = 0; i < 32; i++) {
    const mm = (low + high) / 2;
    if (project(sewing, pointAt(cut, mm)).s < arcMm) low = mm;
    else high = mm;
  }
  return (low + high) / 2;
}

function sectionSpan(
  fixture: ShirtFixture, sides: readonly ShirtSide[], ends: Ends, sideReversed: boolean, stitchOn: 'sewing' | 'cut',
) {
  const [first, last] = ends;
  if (first.spanIndex !== last.spanIndex) throw new Error('The sewing section spans two edges.');
  const side = sides[first.spanIndex]!;
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === side.pieceId)!;
  const origin = piece.contours[0].vertices.findIndex(({ vertexId }) => vertexId === side.vertexIds[0]);
  const cut = pathOf(side.samples, false);
  const mapped = previewShirtStitchingSide(fixture, side, stitchOn, true);
  if (!cut || !mapped || cut.pts.length !== side.samples.length)
    throw new Error('These edges cannot be split reliably at the sewing line.');
  const sewing = mapped.samples === side.samples ? cut : pathOf(mapped.samples, false);
  if (!sewing) throw new Error('The sewing line is missing.');
  const backwards = Boolean(side.walkBackward) !== sideReversed;
  const [trimStart, trimEnd] = side.trim ?? [0, 0];
  const position = (station: SewingPathStation) => {
    const mm = cutDistanceAtSewingStation(cut, sewing, backwards ? sewing.total - station.spanArcMm : station.spanArcMm);
    const edge = Math.min(cut.pts.length - 2, cut.cum.findLastIndex((arc) => arc <= mm));
    const t = (mm - cut.cum[edge]!) / (cut.cum[edge + 1]! - cut.cum[edge]!);
    const from = edge === 0 ? trimStart : 0;
    const to = edge === cut.pts.length - 2 ? 1 - trimEnd : 1;
    return origin + edge + from + (to - from) * t;
  };
  const span = seamSpanBetweenPositions(piece, position(first), position(last));
  const resolved = span && previewShirtStitchingSide(fixture, resolveSide(fixture, span), stitchOn, true);
  const start = resolved?.samples[backwards ? resolved.samples.length - 1 : 0];
  const end = resolved?.samples[backwards ? 0 : resolved.samples.length - 1];
  if (!span || !start || !end || dist(start, first.pointMm) > 0.1 || dist(end, last.pointMm) > 0.1)
    throw new Error('A seam split could not follow this sewing line to within 0.1 mm.');
  return span;
}

export function planUnlinkedSeams(fixture: ShirtFixture, seam: ShirtSeam): Omit<ShirtCustomSeam, 'id' | 'name'>[] {
  if (seam.zipper) throw new Error('Remove the zipper before unlinking this seam.');
  const { sections } = proportionalSewingPlan(fixture, seam);
  if (sections.length < 2) throw new Error('This seam already has just one section.');
  const [a, b] = seamChains(seam);
  const stitchOn = seam.stitchOn ?? 'sewing';
  const length = ([start, end]: Ends) => end.arcMm - start.arcMm;
  if (sections.some((section) => Math.min(length(section.a), length(section.b)) < 1 - 1e-6))
    throw new Error('Each independent seam needs at least 1 mm on both sides.');
  const foldPlans = shirtCutOnFold(fixture);
  const mixedFold = [...a, ...b].some(({ pieceId }) => foldPlans.has(pieceId)) && !cutOnFoldMirrorsSeam(seam, foldPlans);
  return sections.map((section) => {
    return {
      a: sectionSpan(fixture, a, section.a, false, stitchOn),
      b: sectionSpan(fixture, b, section.b, seam.direction === 'reversed', stitchOn),
      direction: 'same', stitchOn, proportional: true, finish: seam.finish, equalLength: seam.equalLength,
      skipFoldMirror: seam.skipFoldMirror || (mixedFold ? true : undefined),
      plannedRatio: seam.plannedRatio ?? length(section.b) / length(section.a),
    };
  });
}

export function nameUnlinkedSeams(seam: ShirtSeam, sections: ReturnType<typeof planUnlinkedSeams>): ShirtCustomSeam[] {
  return sections.map((section, index) => ({ ...section,
    id: index === 0 ? seam.id : uuidv4(),
    name: `${seam.name} · ${index + 1}`,
  }));
}
