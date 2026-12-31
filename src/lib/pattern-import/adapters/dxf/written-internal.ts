import type { IRPath, PtMm } from '../../types';
import { drillMarkOf } from '../../gate/drill-mark';

// A small closed internal line (button placement, for example) is not
// permission to drill a hole. Only use the workbench manifest on an intact
// block. R12 also has one POINT per drill. R2000 has only the symbols.
export function writtenInternalPaths(
  counts: { internal: number; drills: number } | undefined,
  layer: Pick<IRPath, 'closed' | 'pts' | 'id'>[],
  mirrors: number,
  centers: { at: PtMm }[],
) {
  if (!counts || mirrors > counts.internal) return;
  const n = counts.internal - mirrors;
  if (layer.length !== n + counts.drills || (centers.length && centers.length !== counts.drills))
    return;
  for (const [i, symbol] of layer.slice(n).entries()) {
    const drill = drillMarkOf(symbol);
    const center = centers[i]?.at;
    if (!drill || (center && Math.hypot(center.x - drill.at.x, center.y - drill.at.y) > 0.05))
      return;
  }
  return new Set(layer.slice(0, n).map((p) => p.id));
}
