import { WorkBudget } from '../../adapters/budget';
import type { BoxMm, PtMm } from '../../types';
import { cross, dist, dot, sub, unit } from '../grade/vec';
import { LineIndex } from '../tails';
import { PointIndex } from './graph';

export function inBox(p: PtMm, b: BoxMm) {
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

// Short gaps between visible spans of a broken line can support a cut only
// when both printed tangents face one another and neither end has another mate.
export function ownPerimeter(
  lines: PtMm[][],
  box: BoxMm,
  snap: number,
  printedGaps: number[],
  verified: PtMm[][] = [],
  misses?: PtMm[],
) {
  const local = lines.filter((line) => line.some((p) => inBox(p, box)));
  const items = local.map((pts, chain) => ({
    chain,
    pts: pts.length === 1 ? [pts[0], pts[0]] : pts,
  }));
  type End = PtMm & { dir: PtMm; chain: number };
  const endpoints = new PointIndex<End>(2);
  const ends: End[] = [];
  for (const { pts, chain } of items) {
    for (const reverse of [false, true]) {
      const index = reverse ? pts.length - 1 : 0,
        step = reverse ? -1 : 1;
      const p = pts[index];
      let j = index + step;
      while (pts[j] && dist(pts[j], p) < snap) j += step;
      if (!pts[j]) continue;
      const end = { ...p, chain, dir: unit(sub(p, pts[j])) };
      ends.push(end);
      endpoints.add(end);
    }
  }
  const pairs = new Map<End, End>();
  for (const a of ends) {
    const matches = endpoints.near(a, 2).filter((b) => {
      const delta = sub(b, a);
      return (
        a.chain !== b.chain &&
        dist(a, b) > snap &&
        printedGaps.some((gap) => gap > 0 && Math.abs(dist(a, b) - gap) <= snap) &&
        dot(a.dir, b.dir) < -0.98 &&
        dot(delta, a.dir) > 0 &&
        dot(delta, b.dir) < 0 &&
        Math.max(Math.abs(cross(delta, a.dir)), Math.abs(cross(delta, b.dir))) < snap / 2
      );
    });
    if (matches.length === 1) pairs.set(a, matches[0]);
  }
  for (const [a, b] of pairs)
    if (a.chain < b.chain && pairs.get(b) === a) items.push({ chain: items.length, pts: [a, b] });
  for (const pts of verified) items.push({ chain: items.length, pts });
  const index = new LineIndex(items);
  const budget = new WorkBudget();
  // Distance to a set is 1-Lipschitz. This certifies the complete segment,
  // including tile seams and the closing edge, without rounding a coverage share.
  function supported(a: PtMm, b: PtMm): boolean {
    budget.spend(1, 'printed perimeter coverage');
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = index.nearest(m, snap).d,
      half = dist(a, b) / 2;
    if (d + half <= snap) return true;
    if (d > snap || half < 0.005) {
      misses?.push(m);
      return false;
    }
    return supported(a, m) && supported(m, b);
  }
  return (ring: PtMm[], closed = true) => {
    let complete = ring.length >= (closed ? 3 : 2);
    if (!closed && (!complete || !inBox(ring[ring.length - 1], box))) return false;
    for (let i = 0; i < ring.length - (closed ? 0 : 1); i++) {
      const p = ring[i];
      if (inBox(p, box) && supported(p, ring[(i + 1) % ring.length])) continue;
      if (!misses) return false;
      complete = false;
    }
    return complete;
  };
}
