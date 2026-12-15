import { z } from 'zod';

// Same limits as the browser core's remesh-panels command.
export const cellMm = z.number().finite().min(3).max(100);

export function meshGroups(
  panels: readonly { id: string; sourcePieceId?: string }[],
  sizes: ReadonlyMap<string, number>,
) {
  const groups = new Map<number, string[]>();
  const missing = new Set(sizes.keys());
  for (const panel of panels) {
    const id = sizes.has(panel.id) ? panel.id : panel.sourcePieceId;
    if (!id || !sizes.has(id)) continue;
    const edge = cellMm.parse(sizes.get(id));
    const list = groups.get(edge) ?? [];
    list.push(panel.id);
    groups.set(edge, list);
    missing.delete(id);
  }
  if (missing.size) throw Error('missing mesh piece');
  return groups;
}

type End = { vertices: readonly number[] };
type Panel = { id: string; sourcePieceId?: string; vertexStart: number; vertexCount: number };

// Only panels bearing a fastening have extra protected faces to release.
// Resolve source sizes before filtering so an unloaded copy stays untouched.
export function fasteningMeshSizes(
  scene: { panels: readonly Panel[]; closures?: readonly { a: End; b: End }[] },
  sizes: ReadonlyMap<string, number>,
) {
  const result = new Map<string, number>();
  if (!scene.closures?.length) return result;
  const attached = new Set<string>();
  for (const { a, b } of scene.closures) {
    for (const end of [a, b]) {
      const i = end.vertices[0]!;
      const panel = scene.panels.find(
        (p) => i >= p.vertexStart && i < p.vertexStart + p.vertexCount,
      );
      if (!panel) throw Error('missing fastening panel');
      attached.add(panel.id);
    }
  }
  for (const [mm, panels] of meshGroups(scene.panels, sizes))
    for (const id of panels) if (attached.has(id)) result.set(id, mm);
  return result;
}
