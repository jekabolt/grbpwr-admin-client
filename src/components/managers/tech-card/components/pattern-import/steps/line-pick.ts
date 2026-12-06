// The preview line(s) under a click on the sheet (the pieces step's tools, the place window).
import type { PtMm } from 'lib/pattern-import/types';

/** The preview line nearest to `p` within `reach` mm (index = ChainId). */
export function nearestLine(
  previews: readonly Float32Array[],
  p: PtMm,
  reach: number,
  skip: ReadonlySet<number> = new Set(),
): { id: number; at: PtMm } | null {
  let best: { id: number; at: PtMm } | null = null;
  let bd = reach;
  previews.forEach((a, id) => {
    if (skip.has(id)) return;
    for (let i = 0; i + 3 < a.length; i += 2) {
      const ax = a[i];
      const ay = a[i + 1];
      const dx = a[i + 2] - ax;
      const dy = a[i + 3] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
      const q = { x: ax + t * dx, y: ay + t * dy };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bd) {
        bd = d;
        best = { id, at: q };
      }
    }
  });
  return best;
}

/** Every line within `reach` of `p`, nearest first, with its distance (the shared-line click). */
export function linesNear(
  previews: readonly Float32Array[],
  p: PtMm,
  reach: number,
): { id: number; d: number }[] {
  const out: { id: number; d: number }[] = [];
  previews.forEach((a, id) => {
    let bd = Infinity;
    for (let i = 0; i + 3 < a.length; i += 2) {
      const ax = a[i];
      const ay = a[i + 1];
      const dx = a[i + 2] - ax;
      const dy = a[i + 3] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
      bd = Math.min(bd, Math.hypot(ax + t * dx - p.x, ay + t * dy - p.y));
    }
    if (bd <= reach) out.push({ id, d: bd });
  });
  return out.sort((x, y) => x.d - y.d);
}
