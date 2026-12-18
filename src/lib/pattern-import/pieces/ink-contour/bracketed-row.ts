import { ringSelfIntersects } from 'lib/fusing-dxf/spline';
import { WorkBudget } from '../../adapters/budget';
import { apply } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
import { dist, quantile } from '../geom';
import { cross, dot, sub, unit } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';

const reach = 45; // local printed evidence on either side of the reported spur, mm
const onRow = 0.03;
type FramePoint = { u: number; v: number };
type Frame = (p: PtMm) => FramePoint;

// Each row retains its page, clipping group and individual paint operations.
// Old captures without clip provenance cannot confirm this repair.
export function nearbyRows(pages: GuardPage[], size: string, issue: PtMm) {
  return pages.flatMap(({ pose, glyphs }) => {
    const groups = new Map<string, Map<number, PtMm[]>>();
    for (const g of glyphs ?? []) {
      if (g.size !== size || !g.clip) continue;
      const marks = g.marks.map((p) => apply(pose.toSheet, p.x, p.y));
      if (!marks.some((p) => dist(p, issue) <= reach)) continue;
      const group = groups.get(g.clip) ?? new Map<number, PtMm[]>();
      group.set(g.op, (group.get(g.op) ?? []).concat(marks));
      groups.set(g.clip, group);
    }
    return [...groups.values()].map((ops) => [...ops.values()]);
  });
}

function rowFrame(glyphs: PtMm[][], issue: PtMm, tolerance: number) {
  if (glyphs.length < 4) return;
  const points = glyphs.flat();
  if (!points.length) return;
  const farthest = (p: PtMm) => points.reduce((a, b) => (dist(p, a) > dist(p, b) ? a : b));
  const a = farthest(points[0]),
    axis = unit(sub(farthest(a), a));
  const frame: Frame = (p) => {
    const offset = sub(p, issue);
    return { u: dot(offset, axis), v: cross(axis, offset) };
  };
  const marks = glyphs
    .flatMap((g, id) => g.map((p) => ({ ...frame(p), p, id })))
    .sort((a, b) => a.u - b.u);
  const gaps = marks.slice(1).map((p, i) => p.u - marks[i].u);
  const pitch = quantile(gaps, 0.5);
  if (!(pitch > 0) || gaps.some((g) => g > Math.min(4, 2.5 * pitch))) return;
  const vs = marks.map((p) => p.v).sort((a, b) => a - b);
  const mid = vs[Math.floor((vs.length - 1) / 2)];
  if (
    vs[vs.length - 1] - vs[0] > tolerance ||
    marks[0].u >= 0 ||
    marks.at(-1)!.u <= 0 ||
    Math.abs(mid) > 6
  )
    return;
  // A second overlapping series in the same clip must not be interleaved by sorting.
  const seen = new Set<number>();
  let last = -1;
  for (const m of marks) {
    if (m.id !== last && seen.has(m.id)) return;
    seen.add(m.id);
    last = m.id;
  }
  return { marks, frame, mid };
}
type Row = NonNullable<ReturnType<typeof rowFrame>>;
function section(ring: PtMm[], row: Row, tolerance: number) {
  const { marks, mid, frame } = row;
  const lo = marks[0].u,
    hi = marks.at(-1)!.u;
  const poly = ring.map(frame);
  return poly.flatMap((a, i) => {
    const b = poly[(i + 1) % poly.length];
    if (
      Math.max(a.u, b.u) < lo ||
      Math.min(a.u, b.u) > hi ||
      Math.max(a.v, b.v) < mid - 2 * tolerance ||
      Math.min(a.v, b.v) > mid + 2 * tolerance
    )
      return [];
    return [a.u <= b.u ? { a, b } : { a: b, b: a }];
  });
}

// At every source sample and neighbour vertex the same two continuous edges
// must bracket the row. Between stations all three curves are linear.
function bracketed(row: Row, neighbours: PtMm[][], tolerance: number, budget: WorkBudget) {
  const { marks, mid } = row;
  const sections = neighbours.map((r) => section(r, row, tolerance));
  const stations = new Set(marks.map((p) => p.u));
  for (const segs of sections)
    for (const { a, b } of segs) {
      if (a.u === b.u) return false;
      for (const p of [a, b]) if (p.u > marks[0].u && p.u < marks.at(-1)!.u) stations.add(p.u);
    }
  const sorted = [...stations].sort((a, b) => a - b);
  const probes = sorted
    .flatMap((u, i) => (i ? [u, (sorted[i - 1] + u) / 2] : [u]))
    .sort((a, b) => a - b);
  let index = 0,
    side = 0;
  budget.spend(
    probes.length * (sections[0].length + sections[1].length),
    'printed row cross sections',
  );
  for (const u of probes) {
    while (index + 2 < marks.length && marks[index + 1].u < u) index++;
    const m = marks[index],
      n = marks[index + 1];
    if (n.u <= m.u) return false;
    const v = m.v + ((n.v - m.v) * (u - m.u)) / (n.u - m.u);
    const offsets = sections.map((segs) => {
      const hits = segs
        .flatMap(({ a, b }) =>
          a.u <= u && u < b.u ? [a.v + ((b.v - a.v) * (u - a.u)) / (b.u - a.u) - v] : [],
        )
        .filter((h) => Math.abs(h) <= tolerance * 2);
      return hits.length === 1 ? hits[0] : NaN;
    });
    if (!(offsets[0] * offsets[1] < 0) || offsets.some((x) => Math.abs(x) > tolerance))
      return false;
    const sign = Math.sign(offsets[0]);
    if (side && side !== sign) return false;
    side = sign;
  }
  return Math.abs(mid) > tolerance; // the reported defect actually leaves the row
}

function spliceRow(ring: PtMm[], issue: PtMm, row: Row) {
  const { marks, frame, mid } = row,
    n = ring.length;
  const pivot = ring.reduce((a, p, i) => (dist(p, issue) < dist(ring[a], issue) ? i : a), 0);
  const wrap = (i: number) => (i + n) % n;
  const ends = [-1, 1].map((step) => {
    for (let j = 1; j + 2 < n / 2; j++) {
      const i = wrap(pivot + step * j);
      if (dist(ring[i], issue) > reach) break;
      const seq = [i, wrap(i + step), wrap(i + 2 * step)].map((k) => frame(ring[k]));
      if (
        seq.every(
          (p) => p.u > marks[0].u && p.u < marks.at(-1)!.u && Math.abs(p.v - mid) < onRow,
        ) &&
        (seq[1].u - seq[0].u) * (seq[2].u - seq[1].u) > 0
      )
        return { i, u: seq[0].u, out: seq[2].u - seq[0].u };
    }
  });
  const [a, b] = ends;
  if (!a || !b || a.out * (a.u - b.u) <= 0 || b.out * (b.u - a.u) <= 0 || a.u * b.u >= 0) return;
  const lo = Math.min(a.u, b.u),
    hi = Math.max(a.u, b.u);
  const owners = (us: typeof marks) => new Set(us.map((m) => m.id)).size;
  const inner = marks.filter((m) => m.u > lo && m.u < hi);
  if (
    owners(inner) < 2 ||
    owners(marks.filter((m) => m.u <= lo)) < 2 ||
    owners(marks.filter((m) => m.u >= hi)) < 2
  )
    return;
  const patch = inner.map((m) => m.p);
  if (a.u > b.u) patch.reverse();
  return a.i < b.i
    ? [...ring.slice(0, a.i + 1), ...patch, ...ring.slice(b.i)]
    : [...ring.slice(b.i, a.i + 1), ...patch];
}

export function bracketedRowRepair(
  ring: PtMm[],
  issue: PtMm,
  groups: PtMm[][][],
  neighbours: [PtMm[], PtMm[]],
  tolerance: number,
) {
  const budget = new WorkBudget();
  let selected: Row | undefined;
  for (const group of groups) {
    const row = rowFrame(group, issue, tolerance);
    if (!row || !bracketed(row, neighbours, tolerance, budget)) continue;
    if (selected) return;
    selected = row;
  }
  const points = selected && spliceRow(ring, issue, selected);
  if (!points) return;
  // Bound the exact all-pairs check separately from the local cross sections.
  const simplicityBudget = new WorkBudget(32_000_000);
  simplicityBudget.spend((points.length * (points.length - 1)) / 2, 'printed outline simplicity');
  if (!ringSelfIntersects(points)) return points;
}
