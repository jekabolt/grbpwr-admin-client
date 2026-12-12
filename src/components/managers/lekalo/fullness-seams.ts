import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import type { openSlashes } from './fullness';
import { seamChains } from './seam-chain';
import { seamSpanBetweenPositions } from './seam-span';
import { resolveSide, shirtSeamDisplayLengths, type ShirtCustomSeam, type ShirtSeamSpan } from './sewing';

type SpreadMap = Pick<ReturnType<typeof openSlashes>, 'map' | 'mapBoundaryEndpoint'>;
const endpointToleranceMm = 0.1;

function movedEndpoints(side: ShirtSide, result: SpreadMap): readonly [ShirtPoint, ShirtPoint] {
  const { samples } = side;
  const start = samples[0]!;
  const end = samples.at(-1)!;
  return [
    result.mapBoundaryEndpoint(start, samples[1]!),
    result.mapBoundaryEndpoint(end, samples.at(-2)!),
  ];
}

export function rebaseSpreadSeams(
  before: ShirtFixture,
  after: ShirtFixture,
  seams: readonly ShirtCustomSeam[],
  pieceId: string,
  result: SpreadMap,
  failure = 'Keep each slash clear of the seam ends.',
) {
  const piece = after.pieces.find((candidate) => candidate.pieceId === pieceId)!;
  const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  function rebase(span: ShirtSeamSpan): ShirtSeamSpan {
    if (span.pieceId !== pieceId) return span;
    const side = resolveSide(before, span);
    const endpoints = movedEndpoints(side, result);
    if (!span.trim?.some((part) => part > 0) &&
        endpoints.every((point, index) => close(point, result.map(index ? side.samples.at(-1)! : side.samples[0]!)))) return span;
    const positions = endpoints.map((point) => {
      const { seg, t, d } = closestOnPolyline(point, ring, true);
      if (d > endpointToleranceMm) throw new Error(failure);
      return (seg + t) % ring.length;
    });
    const [start, end] = positions;
    const updated = seamSpanBetweenPositions(piece, start!, end! < start! ? end! + ring.length : end!);
    if (!updated) throw new Error(failure);
    return { ...updated, walkBackward: span.walkBackward };
  }
  return seams.map((seam) => {
    if (seam.preserveBaseGeometry) return seam;
    const a = rebase(seam.a);
    const b = rebase(seam.b);
    const aTail = seam.aTail?.map(rebase);
    const bTail = seam.bTail?.map(rebase);
    return a === seam.a && b === seam.b &&
      !aTail?.some((side, index) => side !== seam.aTail?.[index]) &&
      !bTail?.some((side, index) => side !== seam.bTail?.[index])
      ? seam : { ...seam, a, b, aTail, bTail };
  });
}

export function assertSpreadSewing(before: ShirtFixture, after: ShirtFixture, pieceId: string, result: SpreadMap) {
  for (const original of before.seams) {
    const chains = seamChains(original);
    if (!chains.flat().some((side) => side.pieceId === pieceId)) continue;
    const proposed = after.seams.find(({ id }) => id === original.id);
    if (!proposed) throw new Error(`The spread would remove ${original.name}.`);
    const changed = seamChains(proposed);
    for (const [chainIndex, chain] of chains.entries()) for (const [partIndex, side] of chain.entries()) {
      if (side.pieceId !== pieceId) continue;
      const actual = changed[chainIndex]?.[partIndex];
      const [a, b] = movedEndpoints(side, result);
      if (!actual || !close(a, actual.samples[0]!) || !close(b, actual.samples.at(-1)!))
        throw new Error(`Keep each slash clear of the ends of ${original.name}.`);
    }
    if (original.equalLength) {
      const [a, b] = shirtSeamDisplayLengths(after, proposed);
      if (Math.abs(a - b) >= 0.35) throw new Error(`Unlock equal length on ${original.name} before spreading this edge.`);
    }
  }
}

function close(a: ShirtPoint, b: ShirtPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= endpointToleranceMm;
}
