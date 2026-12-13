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
