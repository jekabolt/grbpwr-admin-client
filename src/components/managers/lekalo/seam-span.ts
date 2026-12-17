import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ShirtSeamSpan } from './sewing';

export type SeamEndTrim = readonly [number, number];
export const minimumNotchSectionMm = 1;
type Piece = ShirtFixture['pieces'][number];

export function seamSpanBetweenPositions(piece: Piece, from: number, to: number): ShirtSeamSpan | undefined {
  const vertices = piece.contours[0].vertices;
  const count = vertices.length;
  const epsilon = 1e-8;
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const wrap = Math.floor(low / count) * count;
  const start = low - wrap;
  const finish = high - wrap;
  const a = Math.floor(start + epsilon);
  const b = Math.ceil(finish - epsilon);
  if (finish - start < epsilon || b - a >= count) return;
  const trim = [Math.max(0, start - a), Math.max(0, b - finish)] as const;
  return {
    pieceId: piece.pieceId, from: vertices[a % count]!.vertexId, to: vertices[b % count]!.vertexId,
    crossesOrigin: b >= count || undefined, trim: trim.some((value) => value > epsilon) ? trim : undefined,
    walkBackward: from > to ? true : undefined,
  };
}

export function seamEdgeStops(piece: Piece) {
  const vertices = piece.contours[0].vertices;
  const stops = seamCornerIndices(vertices.map(({ pointMm }) => pointMm));
  return stops.length >= 2 ? stops : vertices.map((_, i) => i);
}

export function seamCornerIndices(ring: readonly ShirtPoint[]) {
  const stops: number[] = [];
  ring.forEach((b, i) => {
    const a = ring[(i + ring.length - 1) % ring.length]!;
    const c = ring[(i + 1) % ring.length]!;
    const first = { x: b.x - a.x, y: b.y - a.y };
    const next = { x: c.x - b.x, y: c.y - b.y };
    const product = Math.hypot(first.x, first.y) * Math.hypot(next.x, next.y);
    if (product && (first.x * next.x + first.y * next.y) / product < 0.9) stops.push(i);
  });
  return stops;
}

export const seamMix = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function trimSeamSamples(points: readonly ShirtPoint[], trim?: SeamEndTrim) {
  if (!trim) return [...points];
  const [a, b] = trim;
  const samples = [...points];
  samples[0] = seamMix(points[0]!, points[1]!, a);
  samples[samples.length - 1] = seamMix(points.at(-1)!, points.at(-2)!, b);
  return samples;
}

export function seamWalkRange(
  vertices: readonly Pick<Piece['contours'][number]['vertices'][number], 'normalizedArc'>[],
  first: number,
  steps: number,
  trim?: SeamEndTrim,
): readonly [number, number] {
  const count = vertices.length;
  const arcAt = (index: number) => vertices[index % count]!.normalizedArc + Math.floor(index / count);
  const a = arcAt(first);
  const b = arcAt(first + steps);
  if (!trim) return [a, b];
  return [
    a + (arcAt(first + 1) - a) * trim[0],
    b - (b - arcAt(first + steps - 1)) * trim[1],
  ];
}
