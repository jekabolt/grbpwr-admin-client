import type { ShirtClothFrame } from '../simulation';
import type { ShirtPoint } from '../fixture';
import { bboxOf, distanceToPolyline } from 'lib/grade-map/geom';
// Only the final draw order is valid after remeshing. The simulator may
// recycle its buffers as soon as the comparison has finished.
export function comparisonChart(frame: Pick<ShirtClothFrame, 'positionsM' | 'patternPositionsMm'>) {
  const chart = frame.patternPositionsMm;
  return chart?.length &&
    chart.length % 6 === 0 &&
    chart.length * 3 === frame.positionsM.length * 2 &&
    chart.every(Number.isFinite)
    ? chart.slice()
    : undefined;
}

export function comparisonStrain(frame: Pick<ShirtClothFrame, 'positionsM' | 'fitMapValues'>) {
  const strain = frame.fitMapValues?.strain;
  return strain?.length &&
    strain.length * 9 === frame.positionsM.length &&
    strain.every(Number.isFinite)
    ? strain.slice()
    : undefined;
}
// Describe the location on this cut. An imported segment has no guaranteed garment semantics.
export function edgeTitle(points: readonly ShirtPoint[], outline: readonly ShirtPoint[]) {
  if (!points.length || !outline.length) return;
  const edge = bboxOf(points),
    piece = bboxOf(outline);
  const w = piece.maxX - piece.minX,
    h = piece.maxY - piece.minY;
  if (edge.maxY < piece.minY + h * 0.18) return 'Lower edge';
  if (edge.minY > piece.maxY - h * 0.18) return 'Upper edge';
  if (edge.maxX < piece.minX + w * 0.18) return 'Left edge';
  if (edge.minX > piece.maxX - w * 0.18) return 'Right edge';
}

export type FitLayer = {
  id: string;
  distance: number;
  pointMm?: ShirtPoint;
  lengthPercent?: number;
};
// Ray intersections are sorted front to back. Never offer the opposite
// side of the garment through the body. Two triangles can share an edge.
export function fittingLayers(
  hits: readonly { distance: number; faceIndex?: number | null; object: object; uv?: ShirtPoint }[],
  cloth: object,
  snapshot: Pick<import('../size-range-fitting').SizeFitSnapshot, 'pieces' | 'strain'>,
) {
  const layers: FitLayer[] = [];
  for (const hit of hits) {
    if (hit.object !== cloth) break;
    const index = hit.faceIndex;
    if (index == null) continue;
    const piece = snapshot.pieces.find((p) => index >= p.start && index < p.start + p.count);
    if (!piece) break;
    if (
      layers.some(
        (layer) => layer.id === piece.id && Math.abs(layer.distance - hit.distance) < 1e-6,
      )
    )
      continue;
    const strain = snapshot.strain?.[index];
    layers.push({
      id: piece.id,
      distance: hit.distance,
      pointMm:
        hit.uv && Number.isFinite(hit.uv.x) && Number.isFinite(hit.uv.y)
          ? { x: hit.uv.x, y: hit.uv.y }
          : undefined,
      lengthPercent:
        strain !== undefined && Number.isFinite(strain) ? (1 + strain) * 100 : undefined,
    });
  }
  return layers;
}

// A physical search radius on the flat pattern, independent of the 3D zoom.
// An operation may return to the same piece on the second side. Measure each
// run separately so gaps and links between pieces never become seam lines.
export function nearbyStitching<
  T extends {
    stitching?: readonly (readonly { pieceId: string; samples: readonly ShirtPoint[] }[])[];
  },
>(rows: readonly T[], piece: string, point: ShirtPoint) {
  return rows
    .flatMap((row) => {
      let mm = Infinity,
        side = -1;
      row.stitching?.forEach((chain, i) => {
        for (const run of chain) {
          if (run.pieceId !== piece || run.samples.length < 2) continue;
          const distance = distanceToPolyline(point, run.samples, false);
          if (distance < mm) {
            mm = distance;
            side = i;
          }
        }
      });
      return mm <= 10 ? [{ row, side, mm }] : [];
    })
    .sort((a, b) => a.mm - b.mm);
}
