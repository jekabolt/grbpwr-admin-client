import { z } from 'zod';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { fromPieceFraction } from './pattern-marks';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

const endpoint = z.object({
  pieceId: z.string().min(1),
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(2).max(256),
});

export const shirtLayerGuideSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  a: endpoint,
  b: endpoint,
  stations: z.number().int().min(2).max(24),
  afterSeamId: z.string().min(1).optional(),
  holdBacking: z.literal(true).optional(),
  stageA: z.literal(true).optional(),
}).refine(({ a, b }) => a.pieceId !== b.pieceId, 'Choose two different pattern pieces.');
export type ShirtLayerGuide = z.infer<typeof shirtLayerGuideSchema>;

export function layerGuidePath(fixture: ShirtFixture, end: ShirtLayerGuide['a']) {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === end.pieceId);
  if (!piece) throw new Error('A piece in the layer join is missing.');
  return end.points.map((point) => fromPieceFraction(piece, point));
}

export function stationsOnLayerGuide(points: readonly ShirtPoint[], count: number) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = lengths.at(-1)!;
  if (total < 1) throw new Error('Each guide must be at least one millimetre long.');
  return Array.from({ length: count }, (_, station) => {
    const distance = total * (station + 1) / (count + 1);
    const i = lengths.findIndex((length) => length >= distance);
    const a = points[i - 1]!, b = points[i]!;
    const t = (distance - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]!);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}

export function validateLayerGuides(fixture: ShirtFixture, guides: readonly ShirtLayerGuide[]) {
  let stations = 0;
  for (const guide of guides) {
    stations += guide.stations;
    if (stations > 64) throw new Error('Use up to 64 guide stitches across the garment.');
    if (guide.afterSeamId && !fixture.seams.some(({ id }) => id === guide.afterSeamId))
      throw new Error('Choose a sewing operation that is still in Assembly Order.');
    for (const end of [guide.a, guide.b]) {
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === end.pieceId);
      if (!piece) throw new Error('Choose an existing piece for each guide.');
      const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      const path = layerGuidePath(fixture, end);
      const probes = stationsOnLayerGuide(path, Math.max(guide.stations, 32));
      if (probes.some((point) => !inside(point, ring)))
        throw new Error(`The guide on ${fixture.pieceDisplayNames.get(piece.pieceId) ?? piece.pieceId} must stay inside the cut edge.`);
    }
  }
}
