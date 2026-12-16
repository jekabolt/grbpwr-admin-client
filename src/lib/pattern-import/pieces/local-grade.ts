import type { PieceCandidate, PieceFamily, PtMm } from '../types';
import { outlineOf, predictPair } from './gfit/checks';
import { dist, segNearest, signedArea } from './geom';
import { anchorOf } from './size-ladder';
import { arcLengths, pointAt } from './grade/vec';
import { CUT_TOLERANCE_MM } from './operator-cut';

export type LocalGrade = {
  from: [number, number];
  points: PtMm[];
  disagreementMm: number;
  outsideGradeMm: number;
  turn?: { end: 'from' | 'to'; at: PtMm; arms: { before: PtMm; after: PtMm }[] };
};

const mix = (a: PtMm, b: PtMm, w: number) => ({
  x: a.x + (b.x - a.x) * w,
  y: a.y + (b.y - a.y) * w,
});

/** Transport this open arc to two actual size endpoints. The rest of the outline never moves. */
export function fitStretch(arc: PtMm[], from: PtMm, to: PtMm) {
  const lengths = [0];
  for (let i = 1; i < arc.length; i++) lengths.push(lengths[i - 1] + dist(arc[i - 1], arc[i]));
  const total = lengths.at(-1)!;
  if (!total) return [from, to];
  const a = arc[0],
    b = arc.at(-1)!;
  return arc.map((p, i) => {
    if (!i) return from;
    if (i === arc.length - 1) return to;
    const t = lengths[i] / total;
    return {
      x: p.x + (from.x - a.x) * (1 - t) + (to.x - b.x) * t,
      y: p.y + (from.y - a.y) * (1 - t) + (to.y - b.y) * t,
    };
  });
}

/** Hold the matched corner/side correspondence through projection. Projecting each endpoint on
 * each neighbour separately can select opposite sides of its seam and trace almost a full lap. */
export function localGrade(f: PieceFamily, c: PieceCandidate) {
  const hint = c.gradeHint;
  if (!hint || hint.extrapolated || !c.printedFragmentSources?.length) return;
  const [lo, hi] = hint.from;
  if (!(lo < c.rank && c.rank < hi)) return;
  const basis = hint.from.map((rank) => {
    const a = f.candidates.find((v) => v.rank === rank);
    if (!a || a.operatorAbsent || a.guard?.status !== 'ready') return;
    const ring = anchorOf(a).ring;
    return ring && outlineOf(ring);
  });
  if (!basis[0] || !basis[1]) return;
  const w = (c.rank - lo) / (hi - lo);
  const model = predictPair(basis[0], basis[1], w, hi - lo, 'stacked', true);
  if (!model?.bases || model.points < 3 || signedArea(model.pts) <= 0) return;
  const { pts, bases } = model,
    n = pts.length;
  const project = (p: PtMm) => {
    let distance = Infinity,
      at = 0;
    for (let i = 0; i < n; i++) {
      const h = segNearest(p, pts[i], pts[(i + 1) % n]);
      if (h.d < distance) {
        distance = h.d;
        at = (i + h.u) % n;
      }
    }
    return at;
  };
  const arcs = bases.map((ring) => {
    const arc = [...ring, ring[0]];
    const lengths = arcLengths(arc);
    return { arc, lengths, perimeter: lengths.at(-1)! };
  });
  const turns = (model.matchedTurns ?? []).map((i) => ({
    at: pts[i],
    arms: arcs.map(({ arc, lengths, perimeter }) => {
      const arm = (d: number) => {
        const p = pointAt(arc, lengths, (lengths[i] + d + perimeter) % perimeter);
        return { x: p.x - arc[i].x, y: p.y - arc[i].y };
      };
      return { before: arm(-3), after: arm(3) };
    }),
  }));
  return (from: PtMm, to: PtMm): LocalGrade | undefined => {
    const a = project(from),
      b = project(to);
    const span = (b - a + n) % n;
    if (span < 1e-8 || span >= n / 2) return;
    const knots = [a];
    for (let k = Math.floor(a) + 1; k < a + span; k++) knots.push(k);
    knots.push(a + span);
    const original = bases.map((ring) =>
      knots.map((k) => {
        const i = Math.floor(k);
        return mix(ring[i % n], ring[(i + 1) % n], k - i);
      }),
    );
    const transfer = original.map((side) => fitStretch(side, from, to));
    const disagreementMm = Math.max(...transfer[0].map((p, i) => dist(p, transfer[1][i])));
    if (disagreementMm > CUT_TOLERANCE_MM) return;
    const points = transfer[0].map((p, i) => mix(p, transfer[1][i], w));
    const hits = points.map((p, i) => segNearest(p, original[0][i], original[1][i]));
    // Bound the entire segment against corresponding positions on the two original sides.
    // The blend weight varies between knots. Its quadratic term peaks at t*(1-t) = 1/4.
    const delta = original[0].map((p, i) => ({
      x: original[1][i].x - p.x,
      y: original[1][i].y - p.y,
    }));
    const outsideGradeMm = Math.max(
      ...hits
        .slice(1)
        .map(
          (hit, i) =>
            Math.max(hit.d, hits[i].d) +
            (Math.abs(hit.u - hits[i].u) * dist(delta[i], delta[i + 1])) / 4,
        ),
    );
    const nearTurns = turns.flatMap((t) =>
      (['from', 'to'] as const)
        .filter((end) => dist(t.at, end === 'from' ? from : to) <= CUT_TOLERANCE_MM)
        .map((end) => ({ ...t, end })),
    );
    return {
      ...(nearTurns.length === 1 ? { turn: nearTurns[0] } : {}),
      from: hint.from,
      disagreementMm,
      outsideGradeMm,
      points,
    };
  };
}
