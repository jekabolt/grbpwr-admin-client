import { dist } from 'lib/grade-map/geom';
import { seamCornerIndices } from '../seam-span';
import type { BoundOutline } from './contour';

// Use a single visible corner as a ruler. Never compare opposite sides
// of a corner, or jump across a narrow dart just because it looks closer.
export function nearbyStations(ring: BoundOutline, ids: readonly string[]) {
  const { outline, vertices, bindings } = ring;
  const corners = new Set(seamCornerIndices(outline));
  if (!corners.size || ids.length < 2) return;
  const wanted = new Map<number, string>();
  const byVertex = new Map(vertices.map((v, i) => [v, i]));
  for (const id of ids) {
    const index = byVertex.get(bindings.get(id) ?? '');
    if (index === undefined) return;
    wanted.set(index, id);
  }
  const n = outline.length;
  let best: { index: number; distances: Map<string, number>; reach: number } | undefined;
  for (const start of corners) {
    for (const sign of [-1, 1]) {
      const distances = new Map<string, number>();
      let walked = 0;
      // The table's focusConnection keeps 38 mm on either side in view.
      for (let i = start; walked <= 38; ) {
        const id = wanted.get(i);
        if (id) distances.set(id, walked);
        if (distances.size === ids.length) {
          if (!best || walked < best.reach) best = { index: start, distances, reach: walked };
          break;
        }
        if (i !== start && corners.has(i)) break;
        const next = (i + sign + n) % n;
        if (next === start) break;
        walked += dist(outline[i], outline[next]);
        i = next;
      }
    }
  }
  if (best) return { corner: outline[best.index], distances: best.distances };
}
