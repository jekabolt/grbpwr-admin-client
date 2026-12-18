import { PATIMPORT, type PieceCandidate, type PieceFamily, type PtMm } from '../types';
import { facingBridges } from './bridges';
import { dist, pointInPoly, segNearest } from './geom';
import { outlineOf } from './gfit/checks';
import { anchorOf } from './size-ladder';
import { CUT_TOLERANCE_MM } from './operator-cut';

/** A size pen also draws internal lines. In a bracketed grade, set aside a printed stroke
 * that enters the interior of both templates across their sides. Keep it selectable, and
 * preserve all corner and notch regions where the two sides can meet in another direction. */
export function gradedCrossings(family: PieceFamily, candidate: PieceCandidate, blank: number) {
  const hint = candidate.gradeHint;
  if (!hint || hint.extrapolated || !candidate.printedFragmentSources?.length) return [];
  const [lo, hi] = hint.from;
  if (!(lo < candidate.rank && candidate.rank < hi)) return [];
  const anchors = hint.from.flatMap((rank) => {
    const c = family.candidates.find((v) => v.rank === rank);
    if (!c || c.operatorAbsent || c.guard?.status !== 'ready') return [];
    const basis = anchorOf(c);
    if (!basis.ok || !basis.ring) return [];
    const outline = outlineOf(basis.ring);
    if (!outline?.corners.length) return [];
    return [
      { ring: basis.ring, turns: [...outline.corners, ...outline.excursions].map((v) => v.p) },
    ];
  });
  if (anchors.length !== 2) return [];
  function nearest(p: PtMm, ring: PtMm[]) {
    let best = Infinity,
      at = p,
      dx = 0,
      dy = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const hit = segNearest(p, a, b);
      if (hit.d < best) {
        best = hit.d;
        at = hit.q;
        dx = b.x - a.x;
        dy = b.y - a.y;
      }
    }
    return { d: best, at, dx, dy };
  }
  const refs = candidate.printedFragmentSources;
  const samples = refs.reduce((n, r) => n + r.line.length, 0);
  const visits = anchors.reduce((n, a) => n + 2 * a.ring.length + a.turns.length, 0);
  if (samples * visits > PATIMPORT.maxWorkUnits) return [];
  const deep = new Set<number>();
  const interior = new Set<number>();
  const ends = new Map<PtMm, number>();
  refs.forEach(({ line }, id) => {
    ends.set(line[0], id);
    ends.set(line[line.length - 1], id);
    if (line.length < 2) return;
    const reach = line.slice(1).reduce((sum, p, i) => sum + dist(line[i], p), 0);
    let entersInterior = false;
    let alwaysInside = true;
    for (const [i, p] of line.entries()) {
      const end = line[i + 1] ?? line[i - 1];
      const dx = end.x - p.x,
        dy = end.y - p.y;
      const [a, b] = anchors.map(({ ring }) => nearest(p, ring));
      if ([a, b].some((s) => Math.abs(dx * s.dx + dy * s.dy) >= Math.abs(dx * s.dy - dy * s.dx)))
        return;
      const spacing = dist(a.at, b.at);
      if (anchors.some(({ turns }) => turns.some((q) => dist(p, q) <= reach + spacing + blank)))
        return;
      const inside = anchors.every(({ ring }) => pointInPoly(p, ring));
      alwaysInside &&= inside;
      if (inside && Math.min(a.d, b.d) > spacing + CUT_TOLERANCE_MM) entersInterior = true;
    }
    if (entersInterior) deep.add(id);
    if (alwaysInside) interior.add(id);
  });
  if (!deep.size) return [];
  // A dash nearer the boundary can be the continuation of an already interior stroke. Keep
  // both ends on this transverse line and use precisely the existing facing-end dash join.
  const excluded = new Set(deep);
  const bridges = facingBridges(
    refs.map((ref, chain) => ({ chain, pts: ref.line })),
    blank,
  );
  for (const bridge of bridges) {
    const a = ends.get(bridge.from),
      b = ends.get(bridge.to);
    if (a == null || b == null || a === b) continue;
    if (deep.has(a) && interior.has(b)) excluded.add(b);
    if (deep.has(b) && interior.has(a)) excluded.add(a);
  }
  return refs.filter((_, id) => excluded.has(id));
}
