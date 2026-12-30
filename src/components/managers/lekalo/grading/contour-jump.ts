import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { anchorIndices } from './contour';
import type { PieceGrading } from './operations';
import type { GradeMode } from './rules';
import type { GradeStack } from './stack';
import type { GridAxis } from './height-grid';
import type { Isolation, Layers } from './layers';
import type { GradeSelection, GradeVisibility } from './view';

export type GradeContourView = {
  drawingId?: string;
  display?: {
    layers: Layers;
    restoreLayers?: Layers;
    grid: boolean;
    isolation: Isolation;
    partner?: string;
    shown?: GradeSelection;
    restore?: GradeVisibility;
  };
  ruler?: import('./contour-ruler').RulerReading;
  dimension: GridAxis;
  mode: GradeMode;
  stack?: GradeStack;
  lens: boolean;
  zoom: number;
  rules: boolean;
  edit: boolean;
};

type Drawing = {
  pieceId: string;
  contours: readonly { vertices: readonly { vertexId: string; pointMm: ShirtPoint }[] }[];
};

type Links = Pick<PieceGrading, 'rings' | 'stale'> & {
  sheet: Pick<PieceGrading['sheet'], 'pieceId' | 'base' | 'projectSize'>;
};

export function contourRuleLabels(model: Links, piece: Drawing) {
  const { sheet, rings, stale } = model;
  const size = sheet.projectSize ?? sheet.base;
  const ring = rings.get(size);
  if (!ring || stale.has(size) || sheet.pieceId !== piece.pieceId) return;
  const points = new Map([...ring.bindings].map(([point, vertex]) => [vertex, point]));
  if (points.size !== ring.bindings.size) return;
  const labels = new Map<string, string>();
  const seen = new Set<string>();
  for (const { vertexId, pointMm } of piece.contours[0]?.vertices ?? []) {
    if (seen.has(vertexId)) return;
    seen.add(vertexId);
    const point = points.get(vertexId);
    const expected = point && ring.anchors.get(point);
    if (point && expected && dist(expected, pointMm) <= 1e-6) labels.set(vertexId, point);
  }
  return labels;
}

// Changing the calculation base never changes which physical cut is on the table.
// Only an explicit binding can cross between sizes. Distance is a veto, never a match.
export function resolveContourPoint(
  model: Links,
  piece: Drawing,
  size: string,
  selection: { point: string } | { vertex: string },
) {
  const { sheet, rings, stale } = model;
  const projectSize = sheet.projectSize ?? sheet.base;
  const physical = rings.get(projectSize);
  if (!physical || piece.pieceId !== sheet.pieceId)
    throw Error('Reopen the original piece to check this point.');
  const point =
    'point' in selection
      ? selection.point
      : [...physical.bindings].find(([, vertex]) => vertex === selection.vertex)?.[0];
  if (!point) throw Error('Select a point with a grading rule on this outline.');
  for (const key of new Set([size, sheet.base, projectSize])) {
    const ring = rings.get(key);
    if (!ring || stale.has(key) || !anchorIndices(ring).has(point))
      throw Error('Review the point on size ' + key + ' before switching editors.');
  }
  const vertex = physical.bindings.get(point)!;
  if (contourRuleLabels(model, piece)?.get(vertex) !== point)
    throw Error(
      'This point has no matching corner on the current outline. Check the grading rule.',
    );
  return { pieceId: piece.pieceId, point, vertex, size, projectSize };
}
