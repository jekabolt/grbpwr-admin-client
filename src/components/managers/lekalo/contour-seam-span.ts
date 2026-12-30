import { stitchStations } from './contour-stitch';
import { dist, pathOf, pointAt, distanceToPolyline } from 'lib/grade-map/geom';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { edgeLengthSpan } from './edge-length';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { previewShirtStitchingSide } from './sewing';

// Seam endpoints are persisted as material IDs. Resolve both possible
// traversals of the stitch ring against the actual sewing path before
// changing its length. Never assume that the DXF rings share winding.
export function editableSeamSpan(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  side: ShirtSide,
  isA: boolean,
) {
  const { pieceId } = side;
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
  if (!piece || side.vertexIds.length < 2) return;
  const start = side.vertexIds[0]!,
    end = side.vertexIds.at(-1)!;
  const span = edgeLengthSpan(piece.contours[0].vertices, start, end);
  if (
    !span ||
    span.length !== side.vertexIds.length ||
    !span.every((p, i) => p.vertexId === side.vertexIds[i])
  )
    return;
  const reverse = !!side.walkBackward !== (!isA && seam.direction === 'reversed');
  const sew =
    seam.proportional && seam.stitchOn === 'cut' ? undefined : stitchStations(fixture, piece);
  if (sew) {
    const points =
      side.fitSewingSamples ?? previewShirtStitchingSide(fixture, side, 'sewing')?.samples;
    const path = points && pathOf(points, false);
    if (!path) return;
    const nearest = (point: (typeof path.pts)[number]) =>
      sew.reduce((a, b) => (dist(a.pointMm, point) <= dist(b.pointMm, point) ? a : b));
    const a = nearest(path.pts[0]!),
      b = nearest(path.pts.at(-1)!);
    if (a === b) return;
    const options = [false, true].map((flip) => {
      const start = (flip ? b : a).vertexId,
        end = (flip ? a : b).vertexId;
      const run = edgeLengthSpan(sew, start, end)!;
      const length = polylineLength(run.map((v) => v.pointMm));
      const mid = pointAt(path, path.total / 2);
      const error =
        Math.abs(length - path.total) +
        distanceToPolyline(
          mid,
          run.map((v) => v.pointMm),
          false,
        );
      return { start, end, length, isA, reverse: flip !== reverse, error };
    });
    const best = options.sort((a, b) => a.error - b.error)[0]!;
    if (best.length < 1 || best.error > Math.max(1, path.total * 0.1)) return;
    return best;
  }
  const length = polylineLength(span.map((p) => p.pointMm));
  if (length < 1) return;
  return {
    start,
    end,
    length,
    isA,
    reverse,
  };
}
