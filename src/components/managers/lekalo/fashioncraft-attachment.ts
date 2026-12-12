import type { FashionCraftInput } from './fashioncraft-input';

type Triple = readonly [number, number, number];

export type FashionCraftAttachment = Readonly<{ vertices: Triple; weights: Triple }>;

/** Locate a source-chart point in metres on the physical mesh. */
export function fashionCraftAttachment(
  input: FashionCraftInput,
  panelId: string,
  [x, y]: readonly [number, number],
): FashionCraftAttachment {
  if (!input.panels.some(({ id }) => id === panelId)) throw new Error(`Missing fitting mesh for ${panelId}.`);
  const attachment = locateFashionCraftAttachment(input, panelId, [x, y]);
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
