import { dist, SegGrid, segNearest } from '../../chains/geom';
import { segIntersect } from '../geom';
import { visibleEdges } from '../source-visibility';
import { PATIMPORT, type PtMm } from '../../types';
import type { GuardPage } from './pdf-ink';

type Edge = { stroke: number; a: PtMm; b: PtMm; radius: number };

/** Index potential carriers before classifying any mark. A different segmentation,
 * a conflicting mark at the other end, or an unknown size cannot exclude a carrier. */
export function markCarriers(page: GuardPage) {
  const edges: Edge[] = [];
  const grid = new SegGrid(5);
  let largest = 0;
  page.strokes.forEach((s, stroke) => {
    const style = page.styles[s.style];
    if (s.background || !style?.strokeRgb) return;
    // Curved / partially masked geometry can veto exclusivity. It cannot grant a size.
    const radius = style.widthMm / 2 + (s.curves?.length ? PATIMPORT.sagittaMm : 0);
    largest = Math.max(largest, radius);
    const count = s.pts.length - (s.closed ? 0 : 1);
    for (let i = 0; i < count; i++) {
      const a = s.pts[i],
        b = s.pts[(i + 1) % s.pts.length];
      const spans = s.clip ? visibleEdges([a, b], s.clip, false) : true;
      if (!spans) continue;
      for (const [lo, hi] of spans === true ? [[0, 1]] : spans) {
        const at = (u: number) => ({ x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) });
        const edge = { stroke, a: at(lo), b: at(hi), radius };
        if (dist(edge.a, edge.b) === 0) continue;
        grid.addSeg(edges.length, 0, edge.a, edge.b);
        edges.push(edge);
      }
    }
  });

  const cache = new Map<number, number[]>();
  return (mark: number): number[] => {
    const known = cache.get(mark);
    if (known) return known;
    const s = page.strokes[mark],
      [a, b] = s.pts;
    const r = page.styles[s.style].widthMm / 2;
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const owners = new Set<number>();
    grid.near(midpoint, dist(a, b) / 2 + r + largest, (id) => {
      const edge = edges[id];
      if (edge.stroke === mark || owners.has(edge.stroke)) return;
      const len = dist(edge.a, edge.b);
      const projection =
        Math.abs((b.x - a.x) * (edge.b.x - edge.a.x) + (b.y - a.y) * (edge.b.y - edge.a.y)) / len;
      // Use the physical contact envelope. Collinear copies of a transverse mark
      // are not longitudinal carriers.
      if (projection >= dist(a, b) || projection > r + edge.radius) return;
      const separation = segIntersect(a, b, edge.a, edge.b)
        ? 0
        : Math.min(
            segNearest(a, edge.a, edge.b).d,
            segNearest(b, edge.a, edge.b).d,
            segNearest(edge.a, a, b).d,
            segNearest(edge.b, a, b).d,
          );
      if (separation <= r + edge.radius) owners.add(edge.stroke);
    });
    const answer = [...owners];
    cache.set(mark, answer);
    return answer;
  };
}
