import type { ShirtPoint } from './fixture';

export function targetSize() {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 44 : 32;
}

// Keep the full target for isolated points. When two targets would overlap,
// split the shared area halfway between the dots on their longest axis.
// The plotted coordinates stay fixed even when the hit box sits against an edge.
export function handleInsets(
  size: number,
  point: ShirtPoint,
  neighbours: readonly ShirtPoint[],
  center = point,
) {
  const half = size / 2;
  let top = 0, right = 0, bottom = 0, left = 0;
  for (const other of neighbours) {
    const dx = other.x - point.x;
    const dy = other.y - point.y;
    if ((!dx && !dy) || Math.abs(dx) >= size || Math.abs(dy) >= size) continue;
    if (Math.abs(dx) >= Math.abs(dy)) {
      const split = point.x + dx / 2 - center.x;
      if (dx > 0) right = Math.max(right, half - split);
      else left = Math.max(left, half + split);
    } else {
      const split = point.y + dy / 2 - center.y;
      if (dy > 0) bottom = Math.max(bottom, half - split);
      else top = Math.max(top, half + split);
    }
  }
  return [top, right, bottom, left] as const;
}
