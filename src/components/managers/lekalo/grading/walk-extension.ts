import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtSeam, ShirtPoint } from '../fixture';
import { seamChains } from '../seam-chain';
import { seamSpansOverlap, shirtSeamCheckGeometry, shirtUnverifiedStitchPieces } from '../sewing';
import { type GradeWalk, walkCut } from './walk-model';

type Extension = {
  seam: ShirtSeam;
  pieceId: string;
  points: ShirtPoint[];
  point: ShirtPoint;
  remaining: number;
  length: number;
  key: string;
};

// Extend only after an explicit choice. Never jump between panels, bridge a
// gap in stitching, or measure across the unsewn part of a fold.
export function walkExtensions(
  { row, plan }: GradeWalk,
  axis: 'a' | 'b',
  cut: boolean,
  from: number,
  reverse: boolean,
  distance: number,
): Extension[] {
  const fixture = row.walkSource;
  const seam = row.diagnostic?.seam;
  if (
    !fixture ||
    !seam ||
    !plan ||
    row.pleat ||
    fixture.projection.sizeToken !== row.size ||
    !Number.isFinite(distance) ||
    distance <= 0 ||
    !plan.stops[from]
  )
    return [];
  if (!plan.sections.length) return [];
  const chain = seamChains(seam)[axis === 'a' ? 0 : 1];
  if (chain.length !== 1) return [];
  const source = chain[0];
  const pieceId = source.pieceId;
  let points: ShirtPoint[] = [];
  let length = 0;
  if (cut) {
    const edge = walkCut(row, axis);
    if (!edge || from !== (reverse ? plan.sections.length : 0)) return [];
    points = [...edge.points];
    length = edge.length;
  } else {
    const sides = shirtSeamCheckGeometry(fixture, seam)?.sides[axis === 'a' ? 0 : 1];
    if (sides?.length !== 1) return [];
    // Continue on the entire verified stitch polyline from the selected stop.
    const start = plan.sections[0][axis][0].stations[0].pointMm;
    points = [...sides[0].samples];
    if (points.length < 2) return [];
    if (dist(start, points[0]) > 1e-5) points.reverse();
    const curve = pathOf(points, false);
    const total = plan.sections.reduce((sum, s) => sum + (axis === 'a' ? s.aMm : s.bMm), 0);
    if (!curve || dist(start, points[0]) > 1e-5 || Math.abs(curve.total - total) > 1e-5) return [];
    const offset = plan.sections
      .slice(0, from)
      .reduce((sum, s) => sum + (axis === 'a' ? s.aMm : s.bMm), 0);
    length = reverse ? offset : total - offset;
    const origin = pointAt(curve, Math.min(curve.total, offset));
    points = reverse
      ? [...curve.pts.filter((_, i) => curve.cum[i] < offset), origin]
      : [origin, ...curve.pts.filter((_, i) => curve.cum[i] > offset)];
  }
  if (reverse) points.reverse();
  const remaining = distance - length;
  const current = pathOf(points, false);
  if (
    !current ||
    !Number.isFinite(current.total) ||
    !Number.isFinite(remaining) ||
    remaining <= 1e-8 ||
    Math.abs(current.total - length) > 1e-5
  )
    return [];
  const join = points.at(-1)!;
  const options: Extension[] = [];
  for (const next of fixture.seams) {
    if (next.id === seam.id || next.foldPlyOf || next.intervalOf || next.joinedPlyOf) continue;
    const chains = seamChains(next);
    for (const i of [0, 1] as const) {
      const other = chains[i][0];
      if (
        chains[i].length !== 1 ||
        other.pieceId !== pieceId ||
        other.contourId !== source.contourId ||
        seamSpansOverlap(source, other)
      )
        continue;
      if (!cut && (next.stitchOn === 'cut' || shirtUnverifiedStitchPieces(fixture, next).length))
        continue;
      const spans = cut ? chains[i] : shirtSeamCheckGeometry(fixture, next)?.sides[i];
      if (spans?.length !== 1) continue;
      const samples = [...spans[0].samples];
      if (samples.length < 2) continue;
      const start = dist(join, samples[0]) <= 1e-5;
      const end = dist(join, samples.at(-1)!) <= 1e-5;
      if (start === end) continue;
      if (end) samples.reverse();
      samples[0] = join;
      const path = pathOf(samples, false);
      if (
        !path ||
        !Number.isFinite(path.total) ||
        !Number.isFinite(spans[0].lengthMm) ||
        Math.abs(path.total - spans[0].lengthMm) > 1e-5 ||
        remaining > path.total
      )
        continue;
      options.push({
        seam: next,
        pieceId,
        points: points.concat(samples.slice(1)),
        length: current.total + path.total,
        remaining,
        point: pointAt(path, remaining),
        key: next.id + ':' + i,
      });
    }
  }
  return options;
}
