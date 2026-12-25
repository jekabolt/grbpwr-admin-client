import type { BoardObject } from './objects';
import type { Rect } from './camera';

type Edge = { id: string; x1: number; y1: number; x2: number; y2: number };
export function mindMapEdges(objects: BoardObject[]): Edge[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  return objects.flatMap((node) => {
    const parent = node.parentNode && byId.get(node.parentNode);
    return parent
      ? [
          {
            id: node.id,
            x1: parent.x + parent.width,
            y1: parent.y + parent.height / 2,
            x2: node.x,
            y2: node.y + node.height / 2,
          },
        ]
      : [];
  });
}

// Clip the segment's parameter interval against the horizontal and vertical slabs.
export function edgeInView({ x1, y1, x2, y2 }: Edge, view: Rect) {
  let start = 0,
    end = 1;
  for (const [origin, delta, min, max] of [
    [x1, x2 - x1, view.x, view.x + view.width],
    [y1, y2 - y1, view.y, view.y + view.height],
  ]) {
    if (delta === 0) {
      if (origin < min || origin > max) return false;
      continue;
    }
    const a = (min - origin) / delta,
      b = (max - origin) / delta;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    if (start > end) return false;
  }
  return true;
}
