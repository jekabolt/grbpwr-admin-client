import { WorkBudget } from '../../adapters/budget';
import { PATIMPORT, type PtMm } from '../../types';
import { bboxOf, segNearest } from '../geom';
import { cross, dist, dot, sub, unit } from '../grade/vec';
import { PointIndex } from './graph';

type Leg = PtMm & { next: PtMm };
type Run = { vertices: PtMm[]; left: Leg; right: Leg };
type InkLine = { size: string; line: PtMm[] };
const pointKey = (p: PtMm) => p.x.toFixed(5) + ',' + p.y.toFixed(5);
const ends = (line: PtMm[]) => pointKey(line[0]) + ';' + pointKey(line[line.length - 1]);
const distinct = (line: PtMm[]) => line.filter((p, i) => !i || dist(p, line[i - 1]) > 1e-6);
const snap = PATIMPORT.snapMm;
const reach = 8;

function continuation(index: PointIndex<Leg>, end: PtMm, prev: PtMm) {
  const ray = unit(sub(end, prev));
  let found: Leg | undefined;
  for (const leg of index.near(end, 3.5)) {
    const delta = sub(leg, end);
    if (
      dist(leg, end) >= 3.5 ||
      dot(delta, ray) <= -0.2 ||
      Math.abs(cross(delta, ray)) >= 0.25 ||
      dot(unit(sub(leg.next, leg)), ray) <= 0.97
    )
      continue;
    // The same PDF path can be repeated on adjacent tiles.
    if (found && (dist(found, leg) > snap || dist(found.next, leg.next) > snap)) return;
    found ??= leg;
  }
  return found;
}

/** Resolve the size from the ordered visible stroke and both uniquely labelled continuations. */
export function orderedRuns(
  solids: Iterable<PtMm[]>,
  paths: { sizes: string[]; points: PtMm[] }[],
  layers: Map<string, PtMm[][]>,
) {
  const byEnds = new Map<string, InkLine[]>(),
    legs = new Map<string, PointIndex<Leg>>();
  const budget = new WorkBudget();
  for (const [size, lines] of layers)
    for (const line of lines) {
      if (line.length < 2) continue;
      const k = ends(line),
        list = byEnds.get(k) ?? [];
      list.push({ size, line });
      byEnds.set(k, list);
    }
  for (const { sizes, points } of paths) {
    if (sizes.length !== 1 || points.length < 2) continue;
    const size = sizes[0],
      grid = legs.get(size) ?? new PointIndex<Leg>(3.5);
    grid.add({ ...points[0], next: points[1] });
    grid.add({ ...points[points.length - 1], next: points[points.length - 2] });
    legs.set(size, grid);
  }
  const seen = new Set<string>(),
    runs = new Map<string, Run[]>();
  for (const line of solids) {
    budget.spend(line.length, 'ordered source vertices');
    const vertices = distinct(line);
    if (vertices.length < 3) continue;
    const lines = byEnds.get(ends(vertices));
    if (!lines) continue;
    const keys = vertices.map(pointKey),
      tag = keys.join(';');
    if (seen.has(tag)) continue;
    seen.add(tag);
    const sizes = new Set<string>();
    for (const ink of lines) {
      budget.spend(ink.line.length, 'ordered stroke matches');
      let i = 0;
      for (const p of ink.line) if (i < keys.length && pointKey(p) === keys[i]) i++;
      if (i === keys.length) sizes.add(ink.size);
    }
    const matches: { size: string; run: Run }[] = [];
    for (const size of sizes) {
      const grid = legs.get(size);
      if (!grid) continue;
      const last = vertices.length - 1;
      const left = continuation(grid, vertices[0], vertices[1]),
        right = continuation(grid, vertices[last], vertices[last - 1]);
      if (left && right && dist(left, right) >= snap)
        matches.push({ size, run: { vertices, left, right } });
    }
    if (matches.length === 1) {
      const { size, run } = matches[0],
        list = runs.get(size) ?? [];
      list.push(run);
      runs.set(size, list);
    }
  }
  return runs;
}

function anchor(ring: PtMm[], leg: Leg) {
  const dir = unit(sub(leg.next, leg)),
    length = dist(leg, leg.next);
  let nearest = -1,
    along = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const rel = sub(ring[i], leg),
      u = dot(rel, dir);
    if (
      u > snap &&
      u < along &&
      u <= length &&
      Math.abs(cross(dir, rel)) <= snap &&
      dist(ring[i], leg) <= reach
    ) {
      nearest = i;
      along = u;
    }
  }
  return nearest;
}

const orient = (a: PtMm, b: PtMm, c: PtMm) => cross(sub(b, a), sub(c, a));
const crosses = (a: PtMm, b: PtMm, c: PtMm, d: PtMm) =>
  orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;

function replaceSpan(ring: PtMm[], run: Run, budget: WorkBudget) {
  const { left, right, vertices } = run;
  budget.spend(2 * ring.length, 'ordered stroke anchors');
  const a = anchor(ring, left),
    b = anchor(ring, right);
  if (a < 0 || b < 0 || a === b) return ring;
  for (const reverse of [false, true]) {
    const start = reverse ? b : a,
      end = reverse ? a : b,
      length = (end - start + ring.length) % ring.length;
    if (length < 2) continue;
    const before: PtMm[] = [];
    for (let i = 0; i <= length; i++) {
      const p = ring[(start + i) % ring.length];
      budget.spend(vertices.length, 'ordered stroke neighbourhood');
      if (!vertices.some((q) => dist(p, q) <= reach)) break;
      before.push(p);
    }
    if (before.length !== length + 1) continue;
    budget.spend(vertices.length * length, 'ordered stroke agreement');
    if (
      vertices.every((p) =>
        before.some((q, i) => i > 0 && segNearest(p, before[i - 1], q).d <= snap),
      )
    )
      continue;
    const segment = [{ x: left.x, y: left.y }, ...vertices, { x: right.x, y: right.y }];
    if (reverse) segment.reverse();
    const patch = distinct([ring[start], ...segment, ring[end]]);
    const rest: PtMm[] = [];
    for (let j = length + 1; j < ring.length; j++) rest.push(ring[(start + j) % ring.length]);
    const unchanged = [ring[end], ...rest, ring[start]];
    budget.spend((patch.length - 1) * (unchanged.length - 1), 'ordered stroke crossings');
    if (
      patch.some(
        (p, i) =>
          i > 0 && unchanged.some((q, j) => j > 0 && crosses(patch[i - 1], p, unchanged[j - 1], q)),
      )
    )
      continue;
    return [...patch, ...rest];
  }
  return ring;
}

/** Only an assembled ring can supply anchors. Keep every vertex outside the replaced arc. */
export function restoreOrderedStroke(points: PtMm[], runs: Run[], check: () => void) {
  const box = bboxOf(points),
    budget = new WorkBudget();
  let ring = points;
  for (const run of runs) {
    check();
    const p = run.left;
    if (
      p.x < box.minX - reach ||
      p.x > box.maxX + reach ||
      p.y < box.minY - reach ||
      p.y > box.maxY + reach
    )
      continue;
    ring = replaceSpan(ring, run, budget);
  }
  return ring === points ? undefined : ring;
}
