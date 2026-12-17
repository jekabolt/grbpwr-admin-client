import { pathOf, pointAt } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { seamCornerIndices } from './seam-span';
import { z } from 'zod';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { fromPieceFraction } from './pattern-marks';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

const endpoint = z.object({
  pieceId: z.string().min(1),
  points: z
    .array(z.object({ x: z.number(), y: z.number() }))
    .min(2)
    .max(256),
});

// Probe even a sparse join along its full length. For denser joins use
// the same resolution as snapping on the paper. Check before allocating
// arrays since the count may come from an edited project.
const minimumProbes = 32;
function guideCapacity(lengthMm: number) {
  return Number.isFinite(lengthMm)
    ? Math.max(minimumProbes, 1 + Math.ceil(lengthMm / PATIMPORT.snapMm))
    : 0;
}
const isCount = (n: number) => Number.isSafeInteger(n) && n >= 2;

export const shirtLayerGuideSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(80),
    a: endpoint,
    b: endpoint,
    stations: z.number().refine(isCount),
    afterSeamId: z.string().min(1).optional(),
    fullSpan: z.literal(true).optional(),
    keepEnds: z.literal(true).optional(),
    holdBacking: z.literal(true).optional(),
    stageA: z.literal(true).optional(),
  })
  .refine(({ a, b }) => a.pieceId !== b.pieceId, 'Choose two different pattern pieces.');
export type ShirtLayerGuide = z.infer<typeof shirtLayerGuideSchema>;

export function layerGuidePath(fixture: ShirtFixture, end: ShirtLayerGuide['a']) {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === end.pieceId);
  if (!piece) throw new Error('A piece in the layer join is missing.');
  return end.points.map((point) => fromPieceFraction(piece, point));
}

export function stationsOnLayerGuide(points: readonly ShirtPoint[], count: number) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = lengths.at(-1)!;
  if (total < 1) throw new Error('Each guide must be at least one millimetre long.');
  if (!isCount(count) || count > guideCapacity(total))
    throw new Error(
      `Choose a whole number of stitches from 2 up to ${guideCapacity(total)} for this guide.`,
    );
  return Array.from({ length: count }, (_, station) => {
    const distance = (total * (station + 1)) / (count + 1);
    const i = lengths.findIndex((length) => length >= distance);
    const a = points[i - 1]!,
      b = points[i]!;
    const t = (distance - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]!);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}

// Imported sewing lines have physical ends, unlike loose placement guides.
// Only divide at a bend if both lines identify the same ordered corner.
// Allocate intervals once for the pair so neither side can skip a corner.
export function surfaceStitchPoints(
  left: readonly ShirtPoint[],
  right: readonly ShirtPoint[],
  count: number,
) {
  function measure(points: readonly ShirtPoint[]) {
    const path = pathOf(points, false);
    if (!path || path.total < 1) return;
    const stops = seamCornerIndices(path.pts).filter((i) => i > 0 && i < path.pts.length - 1);
    return { path, distances: [0, ...stops.map((i) => path.cum[i]!), path.total] };
  }
  const a = measure(left),
    b = measure(right);
  if (
    !a ||
    !b ||
    !isCount(count) ||
    count > guideCapacity(Math.min(a.path.total, b.path.total)) ||
    count < a.distances.length ||
    a.distances.length !== b.distances.length
  )
    return;
  const spans = a.distances.slice(1).map((end, i) => {
    const u = end - a.distances[i]!;
    const v = b.distances[i + 1]! - b.distances[i]!;
    return { length: Math.max(u, v), difference: Math.abs(u - v), steps: 1 };
  });
  if (spans.some((s) => s.difference > PATIMPORT.snapMm)) return;
  for (let i = a.distances.length; i < count; i++) {
    const longest = spans.reduce((x, y) => (x.length / x.steps >= y.length / y.steps ? x : y));
    longest.steps++;
  }
  function walk({ path, distances }: NonNullable<ReturnType<typeof measure>>) {
    const samples = [path.pts[0]!];
    for (const [i, span] of spans.entries()) {
      const start = distances[i]!,
        end = distances[i + 1]!;
      for (let k = 1; k < span.steps; k++)
        samples.push(pointAt(path, start + (k * (end - start)) / span.steps));
      samples.push(pointAt(path, end));
    }
    return samples;
  }
  return { a: walk(a), b: walk(b), hasCorner: spans.length > 1 };
}

export function validateLayerGuides(fixture: ShirtFixture, guides: readonly ShirtLayerGuide[]) {
  for (const guide of guides) {
    if (guide.afterSeamId && !fixture.seams.some(({ id }) => id === guide.afterSeamId))
      throw new Error('Choose a sewing operation that is still in Assembly Order.');
    if (!isCount(guide.stations)) throw new Error('Use at least two stitches on each guide.');
    for (const end of [guide.a, guide.b]) {
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === end.pieceId);
      if (!piece) throw new Error('Choose an existing piece for each guide.');
      const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      const path = layerGuidePath(fixture, end);
      const { minX, minY, maxX, maxY } = piece.cameraMm;
      if (
        path.some(
          ({ x, y }) =>
            x < minX - PATIMPORT.snapMm ||
            x > maxX + PATIMPORT.snapMm ||
            y < minY - PATIMPORT.snapMm ||
            y > maxY + PATIMPORT.snapMm,
        )
      )
        throw new Error('Keep each layer guide on its pattern piece.');
      const probes = stationsOnLayerGuide(path, Math.max(guide.stations, minimumProbes));
      if (probes.some((point) => !inside(point, ring)))
        throw new Error(
          `The guide on ${fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.pieceId} must stay inside the cut edge.`,
        );
    }
  }
}
