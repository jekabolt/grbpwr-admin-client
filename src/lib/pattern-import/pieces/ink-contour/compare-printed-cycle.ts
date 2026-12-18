import { WorkBudget } from '../../adapters/budget';
import type { PtMm } from '../../types';
import { arcLengths, dist, pointAt, projectOn } from '../grade/vec';

export type PrintedInterval = {
  source: PtMm[];
  /** Start and signed length in the cyclic order of the shown ring. */
  from: number;
  length: number;
  deviation: number;
};

/** Compare the whole displayed ring to an independently traced PDF cycle, side by side and
 * turn by turn. Every source joint must occur once, in the same cyclic order. Between the
 * vertices of both curves the paired displacement is affine, so the maximum is at a vertex. */
export function comparePrintedCycle(
  shown: readonly PtMm[],
  legs: readonly PtMm[][],
  branchClear?: (from: PtMm, to: PtMm, ownFrom: PtMm, ownTo: PtMm) => boolean,
) {
  if (shown.length < 3 || legs.length < 2) return;
  const ring = [...shown, shown[0]],
    rr = arcLengths(ring),
    perimeter = rr.at(-1)!;
  if (!perimeter) return;
  const budget = new WorkBudget();
  const positions = legs.map((line) => {
    if (line.length < 2) return NaN;
    budget.spend(ring.length, 'printed cycle joints');
    return projectOn(ring, rr, line[0]).u % perimeter;
  });
  const forward = positions.map(
    (p, i) => (positions[(i + 1) % legs.length] - p + perimeter) % perimeter,
  );
  if (!forward.every((d) => d > 0)) return;
  const revolutions = Math.round(forward.reduce((sum, d) => sum + d, 0) / perimeter);
  // Two joints alone cannot distinguish the two cyclic orders.
  if (legs.length < 3 || (revolutions !== 1 && revolutions !== legs.length - 1)) return;
  const wrap = (u: number) => ((u % perimeter) + perimeter) % perimeter;
  const intervals: PrintedInterval[] = [];
  for (const [i, source] of legs.entries()) {
    if (dist(source.at(-1)!, legs[(i + 1) % legs.length][0]) > 1e-7) return;
    const length = revolutions === 1 ? forward[i] : forward[i] - perimeter,
      from = positions[i];
    const ss = arcLengths(source),
      total = ss.at(-1)!;
    if (!total) return;
    budget.spend(rr.length + ss.length, 'ordered printed cycle');
    let deviation = 0;
    const knots = ss.map((u) => u / total);
    for (const u of rr) {
      const t = wrap((u - from) * Math.sign(length)) / Math.abs(length);
      if (t < 1) knots.push(t);
    }
    let previous: { actual: PtMm; expected: PtMm } | undefined;
    for (const t of knots.sort((a, b) => a - b)) {
      const expected = pointAt(source, ss, total * t),
        actual = pointAt(ring, rr, wrap(from + t * length));
      deviation = Math.max(deviation, dist(expected, actual));
      if (
        previous &&
        branchClear &&
        !branchClear(previous.actual, actual, previous.expected, expected)
      )
        return;
      previous = { actual, expected };
    }
    intervals.push({ source, from, length, deviation });
  }
  return intervals;
}
