import { stationWeldMm, type FashionCraftInput } from './fashioncraft-input';

type Triple = readonly [number, number, number];

export type FashionCraftAttachment = Readonly<{ vertices: Triple; weights: Triple }>;

/** Locate a source-chart point in metres on the physical mesh. */
export function fashionCraftAttachment(
  input: FashionCraftInput,
  panelId: string,
  [x, y]: readonly [number, number],
): FashionCraftAttachment {
  if (!input.panels.some(({ id }) => id === panelId))
    throw new Error(`Missing fitting mesh for ${panelId}.`);
  // a point in a cut allowance (the panel ends on its sewing line) lands on the nearest edge of the panel
  const attachment =
    locateFashionCraftAttachment(input, panelId, [x, y]) ??
    nearestFashionCraftAttachment(input, panelId, [x, y], ALLOWANCE_REACH_M);
  if (!attachment) throw new Error(`A fitting attachment falls outside ${panelId}.`);
  return attachment;
}

export function locateFashionCraftAttachment(
  input: FashionCraftInput,
  panelId: string,
  [x, y]: readonly [number, number],
): FashionCraftAttachment | undefined {
  const panel = input.panels.find(({ id }) => id === panelId);
  if (!panel) return;
  const end = panel.vertexStart + panel.vertexCount;
  for (const vertices of input.triangles) {
    if (vertices[0] < panel.vertexStart || vertices[0] >= end) continue;
    const [[ax, ay], [bx, by], [cx, cy]] = vertices.map((index) => input.vertices[index]!.flat) as [
      [number, number],
      [number, number],
      [number, number],
    ];
    const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(denominator) < 1e-14) continue;
    const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / denominator;
    const b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / denominator;
    const c = 1 - a - b;
    if (Math.min(a, b, c) < -1e-7) continue;
    const weights = [Math.max(0, a), Math.max(0, b), Math.max(0, c)] as const;
    const sum = weights[0] + weights[1] + weights[2];
    return { vertices, weights: [weights[0] / sum, weights[1] / sum, weights[2] / sum] };
  }
}

/** The widest seam allowance a point may sit in and still be moved onto the panel's sewing line. */
const ALLOWANCE_REACH_M = 0.025;

/** The point of the panel closest to a point just outside it, within `reach` metres. */
function nearestFashionCraftAttachment(
  input: FashionCraftInput,
  panelId: string,
  [x, y]: readonly [number, number],
  reach: number,
): FashionCraftAttachment | undefined {
  const panel = input.panels.find(({ id }) => id === panelId);
  if (!panel) return;
  const end = panel.vertexStart + panel.vertexCount;
  let best: FashionCraftAttachment | undefined;
  let bestDistance = reach;
  for (const vertices of input.triangles) {
    if (vertices[0] < panel.vertexStart || vertices[0] >= end) continue;
    for (let k = 0; k < 3; k++) {
      const i = k,
        j = (k + 1) % 3;
      const [ax, ay] = input.vertices[vertices[i]!]!.flat;
      const [bx, by] = input.vertices[vertices[j]!]!.flat;
      const dx = bx - ax,
        dy = by - ay;
      const length2 = dx * dx + dy * dy;
      const along =
        length2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
      // within the mesh weld of the edge's end, the point is that end
      const weld = length2 > 0 ? (stationWeldMm * 0.001) / Math.sqrt(length2) : 1;
      const t = along < weld ? 0 : 1 - along < weld ? 1 : along;
      const distance = Math.hypot(ax + t * dx - x, ay + t * dy - y);
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      const weights = [0, 0, 0];
      weights[i] = 1 - t;
      weights[j] = t;
      best = { vertices, weights: weights as unknown as readonly [number, number, number] };
    }
  }
  return best;
}
