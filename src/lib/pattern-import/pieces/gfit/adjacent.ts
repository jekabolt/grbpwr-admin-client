import type { PieceCandidate, PieceFamily, PtMm } from '../../types';
import { signedArea } from '../geom';
import { arcLengths, dist, pointAt } from '../grade/vec';
import { samples } from '../guard/geometry';
import type { GuardVerdict } from '../guard';
import { isMonotone } from '../fill';
import { CORNER_STRONG_DEG, GFIT_STEP_MM } from './outline';

const wrap = (i: number, n: number) => ((i % n) + n) % n;

function anchors(p: PtMm[]) {
  const n = p.length;
  const turns = p
    .map((q, i) => {
      const a = p[wrap(i - 6, n)],
        b = p[(i + 6) % n];
      const d = Math.atan2(b.y - q.y, b.x - q.x) - Math.atan2(q.y - a.y, q.x - a.x);
      return { i, turn: Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) };
    })
    .filter((c) => c.turn >= (CORNER_STRONG_DEG * Math.PI) / 180)
    .sort((a, b) => b.turn - a.turn || a.i - b.i);
  const used = new Uint8Array(n),
    out: number[] = [];
  for (const { i } of turns)
    if (!used[i]) {
      out.push(i);
      for (let d = -16; d <= 16; d++) used[wrap(i + d, n)] = 1;
    }
  return out.sort((a, b) => a - b);
}

function nearest(p: PtMm, ring: PtMm[], indices: number[]) {
  let best = -1,
    length = Infinity;
  for (const i of indices) {
    const d = dist(p, ring[i]);
    if (d < length) {
      length = d;
      best = i;
    }
  }
  return best;
}

function cornerPairs(a: PtMm[], b: PtMm[]) {
  const ca = anchors(a),
    cb = anchors(b),
    pairs: { i: number; j: number }[] = [];
  for (const i of ca) {
    const j = nearest(a[i], b, cb);
    if (j >= 0 && dist(a[i], b[j]) <= 40 && nearest(b[j], a, ca) === i) pairs.push({ i, j });
  }
  if (!pairs.length)
    return [
      {
        i: 0,
        j: nearest(
          a[0],
          b,
          b.map((_, j) => j),
        ),
      },
    ];
  let best: typeof pairs = [];
  for (let k = 0; k < pairs.length; k++) {
    const start = pairs[k],
      keep = [start];
    let last = 0;
    for (let d = 1; d < pairs.length; d++) {
      const p = pairs[(k + d) % pairs.length],
        pos = wrap(p.j - start.j, b.length);
      if (pos > last) {
        keep.push(p);
        last = pos;
      }
    }
    if (keep.length > best.length) best = keep;
  }
  return best.sort((a, b) => a.i - b.i);
}

function arc(ring: PtMm[], start: number, end: number) {
  const count = wrap(end - start, ring.length) || ring.length;
  const points = Array.from({ length: count + 1 }, (_, i) => ring[(start + i) % ring.length]);
  return { points, lengths: arcLengths(points) };
}

/** Dense, vertex-preserving correspondence between the immediate neighbours.
 * Each pair of corners bounds a stretch parameterised by its own arc length. */
export function adjacentOutline(lower: PtMm[], upper: PtMm[]) {
  const a = samples(lower, GFIT_STEP_MM, true),
    b = samples(upper, GFIT_STEP_MM, true);
  if (a.length < 3 || b.length < 3) return [];
  if (signedArea(a) > 0 !== signedArea(b) > 0) b.reverse();
  const pairs = cornerPairs(a, b),
    out: PtMm[] = [];
  for (let k = 0; k < pairs.length; k++) {
    const from = pairs[k],
      to = pairs[(k + 1) % pairs.length];
    const l = arc(a, from.i, to.i),
      r = arc(b, from.j, to.j);
    const count = Math.max(l.points.length, r.points.length) - 1;
    for (let i = 0; i < count; i++) {
      const p = pointAt(l.points, l.lengths, (l.lengths[l.lengths.length - 1] * i) / count);
      const q = pointAt(r.points, r.lengths, (r.lengths[r.lengths.length - 1] * i) / count);
      out.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    }
  }
  return out;
}

/** Exact distances to the frozen audit's 0.25 mm point samples. */
function distancesTo(points: PtMm[]) {
  type Node = { p: PtMm; axis: 'x' | 'y'; left?: Node; right?: Node };
  function tree(list: PtMm[], depth: number): Node | undefined {
    if (!list.length) return;
    const axis = depth % 2 ? 'y' : 'x',
      mid = list.length >> 1;
    list.sort((a, b) => a[axis] - b[axis]);
    return {
      p: list[mid],
      axis,
      left: tree(list.slice(0, mid), depth + 1),
      right: tree(list.slice(mid + 1), depth + 1),
    };
  }
  const root = tree(points, 0);
  return (q: PtMm) => {
    let best = Infinity;
    function visit(node?: Node) {
      if (!node) return;
      const d = q[node.axis] - node.p[node.axis];
      best = Math.min(best, (q.x - node.p.x) ** 2 + (q.y - node.p.y) ** 2);
      visit(d < 0 ? node.left : node.right);
      if (d * d < best) visit(d < 0 ? node.right : node.left);
    }
    visit(root);
    return Math.sqrt(best);
  };
}

function hiddenError(predicted: PtMm[], actual: PtMm[]) {
  const nearest = distancesTo(samples(actual, 0.25, true));
  const values = predicted.map(nearest).sort((a, b) => a - b);
  if (!values.length) return Infinity;
  const pos = (values.length - 1) * 0.95,
    i = Math.floor(pos),
    f = pos - i;
  return Math.round((values[i] * (1 - f) + values[Math.ceil(pos)] * f) * 100) / 100;
}

export type AdjacentCheck = { seed: number; rank: number; p95: number };
export function deriveAdjacent(
  family: PieceFamily,
  order: readonly (number | undefined)[],
  judge: (ring: PtMm[], rank: number) => GuardVerdict,
  check: () => void,
  onHidden?: (row: AdjacentCheck) => void,
  onVerdict?: (rank: number, status: GuardVerdict['status']) => void,
) {
  const byRank = new Map(family.candidates.map((c) => [c.rank, c]));
  const rows = order.map((rank) => (rank == null ? undefined : byRank.get(rank)));
  const observed = (c: PieceCandidate | undefined) =>
    c?.outcome === 'closed' &&
    c.guard?.status === 'ready' &&
    !c.adjacentGrade &&
    !c.repair &&
    c.nest?.state !== 'built' &&
    !c.derived?.some((d) => ['grade-fill', 'grade-draw', 'shared-rank'].includes(d.kind)) &&
    c.outer.length >= 3
      ? c
      : undefined;
  const needsOutline = (c: PieceCandidate | undefined) =>
    c && !c.hole && !c.adjacentGrade && (c.outcome !== 'closed' || c.guard?.status !== 'ready');
  const anchors = rows.map(observed);
  if (!onHidden && !rows.some((c, i) => needsOutline(c) && anchors[i - 1] && anchors[i + 1]))
    return family;
  const measurable = anchors.flatMap((c) =>
    c ? [{ ...c, areaMm2: Math.abs(signedArea(c.outer)) }] : [],
  );
  if (measurable.length < 3 || !isMonotone(measurable)) return family;
  const errors: number[] = [];
  const holes: { c: PieceCandidate; lo: PieceCandidate; hi: PieceCandidate }[] = [];
  for (let i = 1; i < rows.length - 1; i++) {
    const c = rows[i],
      lo = anchors[i - 1],
      hi = anchors[i + 1];
    if (!c || !lo || !hi || c.hole) continue;
    if (!anchors[i]) {
      if (needsOutline(c)) holes.push({ c, lo, hi });
      continue;
    }
    check();
    const p95 = hiddenError(adjacentOutline(lo.outer, hi.outer), c.outer);
    onHidden?.({ seed: family.seed, rank: c.rank, p95 });
    errors.push(p95);
  }
  if (errors.length < 3 || errors.some((e) => e > 2)) return family;
  const replacements = new Map<number, PieceCandidate>();
  for (const { c, lo, hi } of holes) {
    check();
    const points = adjacentOutline(lo.outer, hi.outer).map((p) => ({
      x: Math.round(p.x * 1000) / 1000,
      y: Math.round(p.y * 1000) / 1000,
    }));
    const verdict = judge(points, c.rank);
    onVerdict?.(c.rank, verdict.status);
    if (verdict.status === 'ready')
      replacements.set(c.rank, {
        ...c,
        ringOrigin: 'ring',
        adjacentGrade: {
          status: 'derived',
          points,
          from: [lo.rank, hi.rank],
          hidden: errors.length,
          worstMm: Math.max(...errors),
          guard: verdict,
        },
      });
  }
  return replacements.size
    ? { ...family, candidates: family.candidates.map((c) => replacements.get(c.rank) ?? c) }
    : family;
}
