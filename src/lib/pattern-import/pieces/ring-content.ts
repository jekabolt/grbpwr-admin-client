// pieces/ — what a cut ring holds: the chains wholly inside it and the texts centred inside it.
// The candidate's `inside` / `textsInside` are what semantics reads a size's features from
// (semantics/features.ts classifyFeatures): they must describe the ring that is written. Both
// places that put a new ring on a candidate read its content here — a printed cut found after the
// fill (apply-printed-cuts) and an operator's or a derived ring that replaced the fill (cutOf).
import type { Chain, ChainId, IRText, PtMm, TextId } from '../types';
import { bboxOf, pointInPoly } from './geom';

export function ringContent(
  ring: readonly PtMm[],
  chains: readonly Pick<Chain, 'id' | 'pts'>[],
  texts: readonly Pick<IRText, 'id' | 'bbox'>[],
  skip: ReadonlySet<ChainId> = new Set(),
): { inside: ChainId[]; textsInside: TextId[] } {
  const bbox = bboxOf(ring);
  const inside = chains
    .filter(
      (c) =>
        !skip.has(c.id) &&
        c.pts.length > 1 &&
        c.pts.every(
          (p) =>
            p.x >= bbox.minX &&
            p.x <= bbox.maxX &&
            p.y >= bbox.minY &&
            p.y <= bbox.maxY &&
            pointInPoly(p, ring),
        ),
    )
    .map((c) => c.id);
  const textsInside = texts
    .filter((t) =>
      pointInPoly({ x: (t.bbox.minX + t.bbox.maxX) / 2, y: (t.bbox.minY + t.bbox.maxY) / 2 }, ring),
    )
    .map((t) => t.id);
  return { inside, textsInside };
}
