import { ringSelfIntersects } from 'lib/fusing-dxf/spline';
import { apply } from '../../adapters/raster/affine';
import { PATIMPORT, type PtMm } from '../../types';
import { segNearest } from '../geom';
import { cross, dist, dot, sub, unit } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';
import type { NamedGlyph } from '../../sizes/glyph-ink';
import { PointIndex } from './graph';

const snap = PATIMPORT.snapMm;
type Crossing = PtMm & { route: PtMm[]; left: PtMm[]; right: PtMm[] };

// A repeated brush paints a long dash and its dots in separate operations.
// Read consecutive operations before comparing distances in the sheet.
export function crossingRuns(glyphs: Pick<NamedGlyph, 'op' | 'marks'>[]): Crossing[] {
  const ops = glyphs.slice().sort((a, b) => a.op - b.op);
  // Subpaths of a single paint operation have no independent paint order.
  const repeated = new Set(ops.filter((g, i) => i > 0 && ops[i - 1].op === g.op).map((g) => g.op));
  const reach = 6;
  const tips = new PointIndex<PtMm & { op: number; direction: PtMm }>(reach);
  for (let i = 0; i + 2 < ops.length; i++) {
    const [dash, first, last] = ops.slice(i, i + 3);
    if ([dash, first, last].some((g) => repeated.has(g.op))) continue;
    if (dash.marks.length < 3 || first.marks.length !== 1 || last.marks.length !== 1) continue;
    const a = first.marks[0],
      b = last.marks[0],
      direction = unit(sub(b, a));
    if (dist(a, b) <= snap || dist(a, b) > reach) continue;
    if (
      !dash.marks.every(
        (p) => dot(sub(p, a), direction) < 0 && Math.abs(cross(sub(p, a), direction)) <= snap,
      )
    )
      continue;
    if (Math.min(dist(a, dash.marks[0]), dist(a, dash.marks.at(-1)!)) > reach) continue;
    tips.add({ ...b, op: last.op, direction });
  }
  const runs: Crossing[] = [];
  const dashes = ops.map((g, i) => (g.marks.length >= 3 ? i : -1)).filter((i) => i >= 0);
  for (let k = 1; k < dashes.length; k++) {
    const i = dashes[k - 1],
      j = dashes[k];
    if (j - i !== 3 || ops.slice(i + 1, i + 3).some((g) => g.marks.length !== 1)) continue;
    if (
      ops.slice(j + 1, j + 3).length !== 2 ||
      ops.slice(j + 1, j + 3).some((g) => g.marks.length !== 1)
    )
      continue;
    if (ops.slice(i, j + 3).some((g) => repeated.has(g.op))) continue;
    const left = ops[i].marks,
      right = ops[j].marks;
    for (const l of [left, left.slice().reverse()])
      for (const r of [right, right.slice().reverse()]) {
        const a = l.at(-1)!,
          b = r[0],
          dir = unit(sub(b, a)),
          length = dist(a, b);
        if (length <= snap || length > reach) continue;
        if (
          [...l, ...r].some((p) => Math.abs(cross(sub(p, a), dir)) > 1.5) ||
          dot(unit(sub(a, l[0])), dir) < 0.97 ||
          dot(unit(sub(r.at(-1)!, b)), dir) < 0.97
        )
          continue;
        const along = (p: PtMm) => dot(sub(p, a), dir);
        if ([l, r].some((dash) => dash.some((p, i) => i > 0 && along(p) < along(dash[i - 1]))))
          continue;
        const dots = [ops[i + 1], ops[i + 2], ops[j + 1], ops[j + 2]]
          .map((g) => g.marks[0])
          .filter((p) => along(p) > 0 && along(p) < length)
          .sort((p, q) => along(p) - along(q));
        if (dots.length !== 2 || dots.some((p) => segNearest(p, a, b).d > snap)) continue;
        const route = [a, ...dots, b];
        const gaps = route.slice(1).map((p, t) => along(p) - along(route[t]));
        if (Math.min(...gaps) <= snap || Math.max(...gaps) > 3 * Math.min(...gaps)) continue;
        for (const tip of tips.near(a, reach)) {
          if (tip.op >= ops[i].op && tip.op <= ops[j + 2].op) continue;
          if (
            Math.abs(dot(tip.direction, dir)) > 0.5 ||
            along(tip) <= along(dots[0]) ||
            along(tip) >= along(dots[1])
          )
            continue;
          const miss = segNearest(tip, dots[0], dots[1]);
          if (
            miss.d <= snap ||
            miss.d > 3 * snap ||
            dot(sub(miss.q, tip), tip.direction) < 0.8 * miss.d
          )
            continue;
          runs.push({ x: tip.x, y: tip.y, route, left: l, right: r });
        }
      }
  }
  return runs;
}

export function printedCrossings(pages: GuardPage[], size: string) {
  return pages.flatMap(({ glyphs, pose }) => {
    const groups = new Map<string, NamedGlyph[]>();
    for (const g of glyphs ?? []) {
      if (!g.clip || g.size !== size) continue;
      const group = groups.get(g.clip) ?? [];
      group.push({ ...g, marks: g.marks.map((p) => apply(pose.toSheet, p.x, p.y)) });
      groups.set(g.clip, group);
    }
    return [...groups.values()].flatMap(crossingRuns);
  });
}

export function restoreCrossingMarks(ring: PtMm[], runs: Crossing[]) {
  if (!runs.length || ring.length < 5) return ring;
  const vertices = new PointIndex(
    1,
    ring.map((p, i) => ({ ...p, i })),
  );
  const proposals = [];
  for (const run of runs) {
    const hits = vertices.near(run, 0.001);
    if (hits.length !== 1) continue;
    const pivot = hits[0].i;
    const route = run.route;
    const wrap = (i: number) => (i + ring.length) % ring.length;
    // Walk outward in ring order: first the dash endpoint and then its far
    // side must be present. Proximity to another pass of the ring cannot count.
    const anchor = (step: number, near: PtMm, far: PtMm) => {
      let travelled = 0,
        end: number | undefined;
      const dir = unit(sub(far, near));
      for (let j = 1; j < ring.length; j++) {
        const i = wrap(pivot + step * j),
          prev = ring[wrap(i - step)],
          p = ring[i];
        travelled += dist(prev, p);
        if (travelled > dist(run, near) + dist(near, far) + 2) break;
        if (dot(sub(p, prev), dir) <= 0) break;
        if (end === undefined && dist(p, near) <= snap) end = i;
        if (end !== undefined && segNearest(p, near, far).d > snap) break;
        if (end !== undefined && dist(p, far) <= snap) {
          const next = ring[wrap(i + step)];
          if (dist(next, far) >= dist(p, far)) return i;
        }
      }
    };
    for (const step of [-1, 1]) {
      const a = anchor(-step, route[0], run.left[0]),
        b = anchor(step, route.at(-1)!, run.right.at(-1)!);
      if (a === undefined || b === undefined) continue;
      const axis = [...run.left, ...route.slice(1, -1), ...run.right];
      proposals.push(step === 1 ? { a, b, axis } : { a: b, b: a, axis: axis.reverse() });
    }
  }
  // Accept a single proven replacement; multiple continuations or overlapping
  // repairs require additional evidence.
  if (proposals.length !== 1) return ring;
  const { a, b, axis } = proposals[0];
  const repaired =
    a < b
      ? [...ring.slice(0, a), ...axis, ...ring.slice(b + 1)]
      : [...ring.slice(b + 1, a), ...axis];
  const pairs = (repaired.length * (repaired.length - 1)) / 2;
  return pairs <= 32_000_000 && !ringSelfIntersects(repaired) ? repaired : ring;
}
