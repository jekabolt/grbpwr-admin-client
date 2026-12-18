import { WorkBudget } from '../../adapters/budget';
import { apply, invert } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
import { dist, polyLen, segNearest } from '../geom';
import { selfIntersects } from '../gfit/checks';
import { dot, sub } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';

const tolerance = 0.3; // millimetres
const reach = 26;
type Patch = { start: number; end: number; mid: PtMm; arc: PtMm[] };

function project(p: PtMm, line: PtMm[]) {
  let distance = Infinity,
    station = 0,
    length = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      len = dist(a, b),
      hit = segNearest(p, a, b);
    if (hit.d < distance) {
      distance = hit.d;
      station = length + len * hit.u;
    }
    length += len;
  }
  return { distance, station };
}

// Follow both printed sides of the old excursion independently. A row across the
// mouth of a printed notch does not establish that the notch should be removed.
function supportsOldArc(
  patch: Patch,
  tip: PtMm,
  marks: PtMm[],
  pages: GuardPage[],
  budget: WorkBudget,
) {
  const { arc, mid } = patch;
  const route = [arc[0], mid, arc[arc.length - 1]];
  const pivot = project(tip, arc).station,
    length = polyLen(arc, false);
  const supported = [false, false];
  for (const mark of marks) {
    budget.spend(arc.length, 'printed notch marks');
    if (project(mark, route).distance <= tolerance) continue;
    const { station, distance } = project(mark, arc);
    if (distance > tolerance / 3) continue;
    if (station > tolerance && station < pivot - tolerance) supported[0] = true;
    if (station > pivot + tolerance && station < length - tolerance) supported[1] = true;
  }
  if (supported.every(Boolean)) return true;
  const intervals = [
    [0, pivot],
    [pivot, length],
  ];
  const samples = intervals.map(([lo, hi]) => {
    const count = Math.ceil((hi - lo) / (tolerance / 3));
    if (hi - lo < 2 * tolerance) return [];
    budget.spend(count + 1, 'printed notch samples');
    let index = 1,
      start = 0;
    return Array.from({ length: count + 1 }, (_, j) => {
      const s = lo + ((hi - lo) * j) / count;
      while (index < arc.length - 1 && start + dist(arc[index - 1], arc[index]) < s) {
        start += dist(arc[index - 1], arc[index]);
        index++;
      }
      const a = arc[index - 1],
        b = arc[index],
        t = (s - start) / (dist(a, b) || 1);
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      return { p, s, away: project(p, route).distance > tolerance };
    });
  });
  for (const { strokes, styles, pose } of pages) {
    for (const stroke of strokes) {
      const clip = stroke.clip,
        style = styles[stroke.style];
      if (
        !clip ||
        stroke.closed ||
        stroke.background ||
        stroke.curves?.length ||
        stroke.masks?.length ||
        style?.fill ||
        style?.dash?.length
      )
        continue;
      const inside = (p: PtMm) =>
        p.x >= clip.minX && p.x <= clip.maxX && p.y >= clip.minY && p.y <= clip.maxY;
      const segments = [];
      for (let i = 1; i < stroke.pts.length; i++) {
        const a = stroke.pts[i - 1],
          b = stroke.pts[i];
        if (!inside(a) || !inside(b)) continue;
        const u = apply(pose.toSheet, a.x, a.y),
          v = apply(pose.toSheet, b.x, b.y);
        if (segNearest(tip, u, v).d <= length + tolerance) segments.push([u, v]);
      }
      if (!segments.length) continue;
      for (const [side, points] of samples.entries()) {
        if (supported[side]) continue;
        let run = 0;
        budget.spend(points.length * segments.length, 'printed notch segments');
        for (const [j, { p, s, away }] of points.entries()) {
          if (away && segments.some(([a, b]) => segNearest(p, a, b).d <= tolerance / 3)) {
            if (j) run += s - points[j - 1].s;
            if (run > tolerance) {
              supported[side] = true;
              break;
            }
          } else run = 0;
        }
      }
      if (supported.every(Boolean)) return true;
    }
  }
  return false;
}

type Paint = { op: number; points: PtMm[] };
/** A size-owned dash with registered dots beyond both ends can also span the
 * spur. Keep the existing outline for review when that interpretation exists. */
function hasDashContinuation(
  groups: Paint[][],
  ring: PtMm[],
  tip: PtMm,
  pivot: number,
  budget: WorkBudget,
) {
  const n = ring.length,
    offset = (i: number, j: number) => (j - i + n) % n;
  for (const paints of groups) {
    const dots = paints.filter((g) => g.points.length === 1).map((g) => g.points[0]);
    for (const { points } of paints) {
      if (points.length < 3) continue;
      const a = points[0],
        b = points[points.length - 1],
        length = dist(a, b);
      if (length < 2 || length > 12) continue;
      const axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const along = (p: PtMm) => dot(sub(p, a), axis);
      const lateral = (p: PtMm) => Math.abs((p.x - a.x) * axis.y - (p.y - a.y) * axis.x);
      if (
        along(tip) <= 0 ||
        along(tip) >= length ||
        lateral(tip) <= tolerance ||
        lateral(tip) >= 2 * length ||
        points.some(
          (p, i) => lateral(p) > tolerance / 2 || (i > 0 && along(p) <= along(points[i - 1])),
        )
      )
        continue;
      const anchors = [new Set<number>(), new Set<number>()];
      for (const p of dots) {
        const u = along(p);
        if (
          lateral(p) >= tolerance ||
          u <= -2 * length ||
          u >= 3 * length ||
          (u >= 0 && u <= length)
        )
          continue;
        budget.spend(n, 'alternative dash anchors');
        const side = anchors[Number(u > length)];
        for (let i = 0; i < n; i++) if (dist(p, ring[i]) <= tolerance / 10) side.add(i);
      }
      for (const left of anchors[0])
        for (const right of anchors[1]) {
          const [start, end] =
            offset(left, pivot) < offset(left, right) ? [left, right] : [right, left];
          if (start === end || pivot === start || pivot === end) continue;
          const maxLength = 4 * dist(ring[left], ring[right]);
          let travelled = 0;
          for (let i = start; i !== end && travelled <= maxLength; i = (i + 1) % n) {
            budget.spend(1, 'alternative dash excursion');
            travelled += dist(ring[i], ring[(i + 1) % n]);
          }
          if (travelled <= maxLength) return true;
        }
    }
  }
  return false;
}

export function restoreDottedSpur(
  ring: PtMm[],
  tip: PtMm,
  pages: GuardPage[],
  label: string,
  file?: string,
) {
  if (!file && new Set(pages.map((p) => p.pose.file)).size > 1) return;
  const localPages = pages.filter(({ pose }) => {
    if (file && pose.file !== file) return false;
    const p = apply(invert(pose.toSheet), tip.x, tip.y);
    return (
      p.x >= -reach && p.y >= -reach && p.x <= pose.widthMm + reach && p.y <= pose.heightMm + reach
    );
  });
  const closed = ring.length > 1 && dist(ring[0], ring[ring.length - 1]) === 0;
  const pts = closed ? ring.slice(0, -1) : ring,
    n = pts.length;
  if (n < 5) return;
  const budget = new WorkBudget();
  const nearest = (p: PtMm) =>
    pts.reduce((best, q, i) => (dist(q, p) < dist(pts[best], p) ? i : best), 0);
  const pivot = nearest(tip),
    forward = (a: number, b: number) => (b - a + n) % n;
  const loop = [...pts, pts[0]],
    marks: PtMm[] = [];
  let patch: Patch | undefined;
  const localPaint: Paint[][] = [];
  for (const { pose, glyphs } of localPages) {
    const groups = new Map<string, Paint[]>(),
      hits: number[] = [];
    for (const g of glyphs ?? []) {
      if (g.size !== label) continue;
      const points = g.marks.map((p) => apply(pose.toSheet, p.x, p.y));
      const nearby = points.some((p) => dist(p, tip) < reach);
      if (nearby) for (const p of points) marks.push(p);
      if (!g.clip) continue;
      const group = groups.get(g.clip) ?? [];
      group.push({ op: g.op, points: nearby ? points : [] });
      groups.set(g.clip, group);
      if (points.length === 1 && dist(points[0], tip) < tolerance / 10) hits.push(g.op);
    }
    for (const group of groups.values()) {
      const local = group.filter((g) => g.points.length);
      if (local.length) localPaint.push(local);
      if (!hits.length || local.length < 5) continue;
      group.sort((a, b) => a.op - b.op);
      const repeated = new Set(
        group.filter((g, i) => i > 0 && g.op === group[i - 1].op).map((g) => g.op),
      );
      for (let j = 2; j + 2 < group.length; j++) {
        const five = group.slice(j - 2, j + 3);
        if (
          five.some((g) => g.points.length !== 1 || repeated.has(g.op)) ||
          !hits.some((op) => op < five[0].op || op > five[4].op)
        )
          continue;
        const row = five.map((g) => g.points[0]),
          [before, a, mid, b, after] = row;
        const axis = sub(b, a),
          steps = row.slice(1).map((p, i) => sub(p, row[i]));
        const lengths = steps.map((v) => Math.hypot(v.x, v.y));
        if (
          Math.min(...lengths) <= tolerance ||
          Math.max(...lengths) > 2 * Math.min(...lengths) ||
          steps.some((v) => dot(v, axis) <= 0) ||
          segNearest(mid, a, b).d > tolerance
        )
          continue;
        budget.spend(8 * n, 'printed dot registration');
        let start = nearest(a),
          end = nearest(b);
        if (
          dist(a, pts[start]) > tolerance / 10 ||
          dist(b, pts[end]) > tolerance / 10 ||
          start === end
        )
          continue;
        if (forward(start, end) > n / 2) [start, end] = [end, start];
        const span = forward(start, end),
          offset = forward(start, pivot);
        if (
          !offset ||
          offset >= span ||
          [before, after].some((p) => forward(start, nearest(p)) < span)
        )
          continue;
        if (
          project(mid, loop).distance <= tolerance ||
          [before, after].some((p) => project(p, loop).distance > tolerance)
        )
          continue;
        const arc = Array.from({ length: span + 1 }, (_, i) => pts[(start + i) % n]);
        if (polyLen(arc, false) > 4 * (lengths[1] + lengths[2])) continue;
        if (
          patch &&
          (start !== patch.start || end !== patch.end || dist(mid, patch.mid) > 0.000001)
        )
          return;
        patch = { start, end, mid, arc };
      }
    }
  }
  if (
    !patch ||
    hasDashContinuation(localPaint, pts, tip, pivot, budget) ||
    supportsOldArc(patch, tip, marks, localPages, budget)
  )
    return;
  const { start, end, mid } = patch;
  const result =
    start < end
      ? [...pts.slice(0, start + 1), mid, ...pts.slice(end)]
      : [...pts.slice(end, start + 1), mid];
  if (selfIntersects(result)) return;
  if (closed) result.push(result[0]);
  return result;
}
