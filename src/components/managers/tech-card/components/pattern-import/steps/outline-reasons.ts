import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import type { Fault } from 'lib/pattern-import/pieces/guard/geometry';

/** A refusal in a row's few words; the whole of REFUSED is the row's title. */
export const REFUSED_SHORT: Record<NonNullable<PieceCandidate['gradeRefusal']>, string> = {
  'sizes-not-distinguished': 'sizes drawn alike',
  'size-count': 'size count open',
  'grade-ambiguous': 'two size layouts fit',
};

export const guardLabels = {
  corner_miss: 'missed corner',
  corner_over: 'corner overshoot',
  corner_blind: 'verify size at corner',
  jump: 'on another size',
  own: 'verify stroke ownership',
  spur: 'sharp turns',
  jog: 'sideways step',
};

type ReviewLocation = { issue: number; indices: number[]; label: string };

// The turn detector samples at up to 0.5 mm, with a 16-sample window for a spur.
// Pair a corner diagnosis with a spur at that corner, including across the ring seam.
export function outlineLocations(issues: Fault[], ring: readonly PtMm[]): ReviewLocation[] {
  const corner = (f: Fault) => ['corner_over', 'corner_miss', 'corner_blind'].includes(f.kind);
  const stations = new Map<number, number>();
  let perimeter = 0;
  function station(index: number) {
    const cached = stations.get(index);
    if (cached !== undefined) return cached;
    let best = Infinity;
    let position = 0;
    let length = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const segment = Math.hypot(a.x - b.x, a.y - b.y);
      const near = segNearest(issues[index].at, a, b);
      if (near.d < best) {
        best = near.d;
        position = length + near.u * segment;
      }
      length += segment;
    }
    perimeter = length;
    stations.set(index, position);
    return position;
  }
  function sameCorner(a: number, b: number) {
    const p = issues[a].at;
    const q = issues[b].at;
    if (Math.hypot(p.x - q.x, p.y - q.y) > 1 || ring.length < 3) return false;
    const distance = Math.abs(station(a) - station(b));
    return Math.min(distance, perimeter - distance) <= 8;
  }
  const pairs = new Map<number, number>();
  for (const [i, issue] of issues.entries()) {
    if (issue.kind !== 'spur') continue;
    const corners = issues.flatMap((f, j) => (corner(f) && sameCorner(i, j) ? [j] : []));
    if (corners.length === 1) pairs.set(i, corners[0]);
  }
  return issues.flatMap((f, i) => {
    if (pairs.has(i)) return [];
    const indices = [i, ...[...pairs].filter(([, j]) => j === i).map(([spur]) => spur)];
    return [
      { issue: i, indices, label: indices.length > 1 ? 'Correct corner' : guardLabels[f.kind] },
    ];
  });
}

/** Explain the first documented reason that this size has no closed cut. */
export function leakReason(c: PieceCandidate): string {
  const why = c.gradeHint?.refusals[0] ?? c.gradeTryWhy?.[0];
  if (why === 'not-bracketed')
    return 'No smaller and larger outline of this piece is confirmed to derive this size from: close it on the pieces step, or say it is not here.';
  if (why?.startsWith('E1'))
    return 'Too little of the outline could be traced to lines for this size.';
  if (why?.startsWith('E2'))
    return 'The lines for this size leave an unsupported stretch at the gap.';
  return 'The lines on the sheet could not confirm a closed cut for this size.';
}

export function outlineReason(c: PieceCandidate): string {
  if (c.operatorCorner) return 'Operator confirmed';
  if (c.hole) return 'Cut meets a missing page';
  switch (c.outcome) {
    case 'refused':
      return c.gradeRefusal ? REFUSED_SHORT[c.gradeRefusal] : 'Size outline unresolved';
    case 'leak':
      return 'Fill escapes the piece';
    case 'merged':
      return 'Fill contains multiple pieces';
    case 'tiny':
      return 'Filled area is too small';
    case 'closed':
      return c.guard?.status === 'not-judged'
        ? 'Size stroke unverified'
        : 'Outer contour needs review';
  }
}
