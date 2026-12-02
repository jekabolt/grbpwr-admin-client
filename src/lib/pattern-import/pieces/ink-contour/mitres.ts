import { ringSelfIntersects } from 'lib/fusing-dxf/spline';
import { WorkBudget } from '../../adapters/budget';
import { apply } from '../../adapters/raster/affine';
import type { PtMm, Sheet } from '../../types';
import { nearestOnRing } from './corner';
import { printedMitre } from '../clipped-mark-loop';
import { dist, segNearest } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';
import type { GuardVerdict } from '../guard';
import { cross, dot, sub, unit } from '../grade/vec';

type Corner = NonNullable<ReturnType<typeof printedMitre>>;
type Join = { start: number; count: number; points: PtMm[] };
const SEARCH = 12;
const ARM_REACH = 14;
const ON_LINE = 0.3;

// Follow an outward continuation of the mask centreline. Consecutive glyphs along one
// arm corroborate it; overlapping series at its nearest end give competing attachments.
function attachments(series: PtMm[][], end: PtMm, vertex: PtMm) {
  const direction = unit(sub(end, vertex));
  const along = (p: PtMm) => dot(sub(p, end), direction);
  const hits = series
    .flatMap((points) => {
      if (
        !points.every((p) => Math.abs(cross(sub(p, end), direction)) <= ON_LINE && along(p) >= -0.6)
      )
        return [];
      const marks = [...points].sort((a, b) => along(b) - along(a));
      const near = along(marks[marks.length - 1]);
      return dist(end, marks[marks.length - 1]) <= ARM_REACH && along(marks[0]) - near > ON_LINE
        ? [{ marks, near }]
        : [];
    })
    .sort((a, b) => a.near - b.near);
  if (!hits.length) return [];
  return hits.filter((hit) => hit.near <= along(hits[0].marks[0]) + ON_LINE);
}

function join(ring: PtMm[], c: Corner, a: PtMm[], b: PtMm[]): Join | undefined {
  let lo = nearestOnRing(ring, a[0]);
  let hi = nearestOnRing(ring, b[0]);
  if (Math.max(lo.d, hi.d) > ON_LINE || lo.index === hi.index) return;
  const points = [lo.q, ...a.slice(1), c.entry, c.vertex, c.exit, ...b.slice(1).reverse(), hi.q];
  const n = ring.length;
  if ((hi.index - lo.index + n) % n > n / 2) {
    [lo, hi] = [hi, lo];
    points.reverse();
  }
  const count = (hi.index - lo.index + n) % n;
  // The anchors must bracket a local excursion on this corner's arms.
  for (let j = 1; j <= count; j++) {
    const p = ring[(lo.index + j) % n];
    if (Math.min(segNearest(p, a[0], c.vertex).d, segNearest(p, b[0], c.vertex).d) > SEARCH) return;
  }
  return { start: lo.index, count, points };
}

export function repairPrintedMitres(
  ring: PtMm[],
  issues: GuardVerdict['issues'],
  sources: { quads: PtMm[][]; series: PtMm[][] }[],
) {
  const budget = new WorkBudget();
  const choices = issues.map(() => [] as Join[]);
  for (const { quads, series } of sources) {
    const nearby = quads.filter((q) =>
      issues.some((f) => q.some((p) => dist(p, f.at) <= SEARCH + ARM_REACH)),
    );
    for (let i = 0; i < nearby.length; i++) {
      for (let j = i + 1; j < nearby.length; j++) {
        budget.spend(1, 'printed corner pairs');
        const c = printedMitre(nearby[i], nearby[j]);
        if (!c) continue;
        const hits = issues.flatMap((f, k) => (dist(c.vertex, f.at) <= SEARCH ? [k] : []));
        if (!hits.length) continue;
        budget.spend(series.length * 2, 'printed corner arms');
        const a = attachments(series, c.entry, c.vertex);
        const b = attachments(series, c.exit, c.vertex);
        if (!a.length || !b.length) continue;
        if (a.length !== 1 || b.length !== 1) return;
        const patch = join(ring, c, a[0].marks, b[0].marks);
        if (!patch) continue;
        for (const k of hits) choices[k].push(patch);
      }
    }
  }
  if (choices.some((list) => list.length !== 1)) return;
  const patches = [...new Set(choices.flat())];
  if (!patches.length) return;
  const n = ring.length,
    start = patches[0].start;
  const shifted = patches
    .map((p) => ({ ...p, start: (p.start - start + n) % n }))
    .sort((a, b) => a.start - b.start);
  const roll = [...ring.slice(start), ...ring.slice(0, start)];
  const out: PtMm[] = [];
  let pos = 0;
  for (const p of shifted) {
    if (pos > p.start || p.start + p.count >= n) return;
    for (let i = pos; i <= p.start; i++) out.push(roll[i]);
    for (const point of p.points) out.push(point);
    pos = p.start + p.count + 1;
  }
  const points = out
    .concat(roll.slice(pos))
    .filter((p, i, a) => dist(p, a[(i + 1) % a.length]) > 1e-8);
  budget.spend((points.length * (points.length - 1)) / 2, 'printed outline simplicity');
  if (points.length >= 3 && !ringSelfIntersects(points)) return points;
}

// Keep masks and glyphs on their original page. A different tile can paint the same area.
export function mitreSources(sheet: Sheet, pages: GuardPage[]) {
  const byPage = new Map<string, Map<string, PtMm[]>>();
  for (const p of sheet.paths) {
    const style = sheet.styles[p.style];
    if (!style?.fill || !style.clipQuad || !p.visibleFill?.length || p.background || p.unknownPaint)
      continue;
    const id = JSON.stringify([p.src.file, p.src.page]);
    const quads = byPage.get(id) ?? new Map<string, PtMm[]>();
    quads.set(JSON.stringify(style.clipQuad), style.clipQuad);
    byPage.set(id, quads);
  }
  return (label: string) =>
    pages.flatMap(({ pose, glyphs }) => {
      const set = byPage.get(JSON.stringify([pose.file, pose.page]));
      if (!set || !glyphs) return [];
      const series = glyphs
        .filter((g) => g.size === label && g.marks.length >= 3)
        .map((g) => g.marks.map((p) => apply(pose.toSheet, p.x, p.y)));
      return series.length ? [{ quads: [...set.values()], series }] : [];
    });
}
