import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtSeam, ShirtSide } from './fixture';

type Span = { seam: Pick<ShirtSeam, 'id'>; part: Pick<ShirtSide, 'samples'> };

// Use the paths actually drawn by Check lengths, including the other
// edge of a fold. A full panel can extend far beyond the selected join.
export function checkedSeamBounds(
  id: string,
  spans: ReadonlyMap<string, readonly Span[]>,
  pieces: readonly PatternImportDxfPhaseECadTablePieceLayoutV1[],
  height: number,
  covered: number,
) {
  if (!Number.isFinite(height) || !Number.isFinite(covered) || covered < 0 || height <= covered)
    return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [pieceId, edges] of spans) {
    const active = edges.filter((edge) => edge.seam.id === id);
    if (!active.length) continue;
    const piece = pieces.find((p) => p.identity.pieceId === pieceId);
    if (!piece) return;
    const transform = cadTablePieceRigidTransformV1(piece);
    for (const { part } of active) {
      if (!part.samples.length) return;
      for (const sample of part.samples) {
        const { x, y } = transform.toDisplay(sample);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const span = Math.max(maxX - minX, maxY - minY);
  if (!Number.isFinite(span) || span <= 0) return;
  const pad = Math.max(1, span * 0.12);
  // CAD y increases upwards. Reserve the toolbar's share of the height
  // before the sheet viewport expands the box to the canvas aspect ratio.
  const top = ((maxY - minY + 2 * pad) * covered) / (height - covered);
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad + top };
}
