// G27 (owner's plan, stage 5 — unconditional): every written cut is ONE simple closed ring, judged
// on the raw vertices of the file. The card's parser does not see this: `sanitizeLoop`
// (lib/nesting/geom/clipper.ts) unions the loop with NonZero fill and keeps the largest path, so a
// self-crossing lobe of any size is silently removed (Oahu: a 20 mm loop, 650 raw vertices → 647
// parsed). There is no threshold to tune there — only exact duplicate points are dropped
// (`stripDegenerate` 1e-4 cm, `dedupePath64`) — so the check reads the file, not the parse.
import type { PtMm } from '../types';

/** Where a ring touches or crosses itself: the point and the two segment indexes. */
export type RingHit = { at: PtMm; i: number; j: number; kind: 'cross' | 'touch' | 'fold' };

const EPS = 1e-9;

const orient = (a: PtMm, b: PtMm, c: PtMm) => {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(v) <= EPS ? 0 : Math.sign(v);
};
const onSeg = (a: PtMm, b: PtMm, p: PtMm) =>
  Math.min(a.x, b.x) - EPS <= p.x &&
  p.x <= Math.max(a.x, b.x) + EPS &&
  Math.min(a.y, b.y) - EPS <= p.y &&
  p.y <= Math.max(a.y, b.y) + EPS;

/** Segments ab and cd meet: 'cross' through each other, 'touch' at an end or along a run. */
function meet(a: PtMm, b: PtMm, c: PtMm, d: PtMm): { at: PtMm; kind: 'cross' | 'touch' } | null {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) {
    const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
    const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
    return { at: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, kind: 'cross' };
  }
  if (o1 === 0 && onSeg(a, b, c)) return { at: c, kind: 'touch' };
  if (o2 === 0 && onSeg(a, b, d)) return { at: d, kind: 'touch' };
  if (o3 === 0 && onSeg(c, d, a)) return { at: a, kind: 'touch' };
  if (o4 === 0 && onSeg(c, d, b)) return { at: b, kind: 'touch' };
  return null;
}

/**
 * Every place a closed ring is not simple, up to `max`: two non-adjacent segments that cross or
 * touch, or two adjacent ones that fold back onto each other. Exact repeated vertices are skipped
 * (a writer artefact, not a shape). Sweep over x: O(n log n + k).
 */
export function ringSelfHits(ring: readonly PtMm[], max = 5): RingHit[] {
  const pts: PtMm[] = [];
  for (const p of ring) {
    const q = pts[pts.length - 1];
    if (!q || q.x !== p.x || q.y !== p.y) pts.push(p);
  }
  while (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y)
    pts.pop();
  const n = pts.length;
  const out: RingHit[] = [];
  if (n < 3) return out;
  const seg = (i: number): [PtMm, PtMm] => [pts[i], pts[(i + 1) % n]];
  // adjacent segments: a fold back (the next one returns along this one)
  for (let i = 0; i < n && out.length < max; i++) {
    const [a, b] = seg(i);
    const c = pts[(i + 2) % n];
    if (orient(a, b, c) !== 0) continue;
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (dot < 0) out.push({ at: b, i, j: (i + 1) % n, kind: 'fold' });
  }
  const order = [...Array(n).keys()].sort(
    (p, q) => Math.min(seg(p)[0].x, seg(p)[1].x) - Math.min(seg(q)[0].x, seg(q)[1].x),
  );
  for (let k = 0; k < n && out.length < max; k++) {
    const i = order[k];
    const [a, b] = seg(i);
    const right = Math.max(a.x, b.x) + EPS;
    for (let l = k + 1; l < n && out.length < max; l++) {
      const j = order[l];
      const [c, d] = seg(j);
      if (Math.min(c.x, d.x) > right) break;
      const gap = Math.abs(i - j);
      if (gap <= 1 || gap === n - 1) continue; // neighbours share a vertex by construction
      if (
        Math.max(a.y, b.y) + EPS < Math.min(c.y, d.y) ||
        Math.max(c.y, d.y) + EPS < Math.min(a.y, b.y)
      )
        continue;
      const m = meet(a, b, c, d);
      if (m) out.push({ at: m.at, i: Math.min(i, j), j: Math.max(i, j), kind: m.kind });
    }
  }
  return out;
}
