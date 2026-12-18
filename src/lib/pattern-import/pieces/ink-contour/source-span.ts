import { WorkBudget } from '../../adapters/budget';
import type { PtMm } from '../../types';
import { SegGrid, resample, segNearest, segIntersect } from '../geom';
import { dist } from '../grade/vec';

/** Compare the full outlines, including the interiors of long straight edges. */
export function sameReviewOutline(a: PtMm[], b: PtMm[]) {
  function follows(source: PtMm[], target: PtMm[]) {
    const grid = new SegGrid(4);
    grid.addPolyline(0, target, true);
    const near = (p: PtMm) => {
      let found = false;
      grid.near(p, 0.5, (_owner, i) => {
        if (!found && segNearest(p, target[i], target[(i + 1) % target.length]).d <= 0.5)
          found = true;
      });
      return found;
    };
    return source.every(near) && resample(source, 0.5, true).every(near);
  }
  return a === b || (a.length >= 3 && b.length >= 3 && follows(a, b) && follows(b, a));
}
function locate(point: PtMm, line: PtMm[], budget: WorkBudget) {
  budget.spend(line.length, 'printed stroke projection');
  let i = 1,
    hit = segNearest(point, line[0], line[1]);
  for (let j = 2; j < line.length; j++) {
    const next = segNearest(point, line[j - 1], line[j]);
    if (next.d < hit.d) {
      i = j;
      hit = next;
    }
  }
  return { ...hit, i };
}

const distinct = (line: PtMm[]) => line.filter((p, i) => !i || dist(p, line[i - 1]) > 1e-6);
const length = (line: PtMm[]) => line.reduce((l, p, i) => (i ? l + dist(p, line[i - 1]) : 0), 0);
function clip(line: PtMm[], a: ReturnType<typeof locate>, b: ReturnType<typeof locate>): PtMm[] {
  if (a.i + a.u > b.i + b.u) return clip(line, b, a).reverse();
  return distinct([a.q, ...line.slice(a.i, b.i), b.q]);
}

/** Find locally supported replacements on continuous paths assigned to exactly this size. */
export function* printedSpans(ring: PtMm[], issue: PtMm, paths: PtMm[][], ink: PtMm[][]) {
  if (ring.length < 3) return;
  const budget = new WorkBudget();
  const centre = ring.reduce((j, p, i) => (dist(p, issue) < dist(ring[j], issue) ? i : j), 0);
  const sides = [-1, 1].map((sign) => {
    const candidates: { i: number; p: PtMm; mm: number }[] = [];
    let i = centre,
      mm = 0;
    for (let n = 1; n < ring.length / 2; n++) {
      const j = (i + sign + ring.length) % ring.length;
      mm += dist(ring[i], ring[j]);
      i = j;
      if (mm > 22) break;
      if (mm >= 4) candidates.push({ i, p: ring[i], mm });
    }
    return candidates.reverse();
  });
  const visible: { a: PtMm; b: PtMm }[] = [];
  for (const line of ink)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      if (segNearest(issue, a, b).d < 40) visible.push({ a, b });
    }
  const seen = new Set<string>();
  for (const line of paths) {
    if (line.length < 2 || locate(issue, line, budget).d > 6) continue;
    const anchors = sides.map((side) => {
      for (const pos of side) {
        const hit = locate(pos.p, line, budget);
        if (hit.d <= 0.3) return { ...pos, hit };
      }
    });
    const [a, b] = anchors;
    if (!a || !b) continue;
    const ref = clip(line, a.hit, b.hit);
    if (ref.length < 2 || Math.abs(length(ref) - a.mm - b.mm) > 12) continue;
    const roll = [...ring.slice(a.i), ...ring.slice(0, a.i)],
      end = (b.i - a.i + ring.length) % ring.length;
    if (!resample(roll.slice(0, end + 1), 0.5).some((p) => locate(p, ref, budget).d > 0.3))
      continue;
    const patch = distinct([a.p, ...ref, b.p]),
      key = JSON.stringify(patch);
    if (seen.has(key)) continue;
    seen.add(key);
    // Tile clipping can retain a vector's invisible extension. Check every half-millimetre
    // of the proposed arc against visible segments of the selected size.
    let supported = true;
    for (let i = 1; i < patch.length && supported; i++) {
      const p = patch[i - 1],
        q = patch[i],
        steps = Math.ceil(dist(p, q) / 0.5);
      budget.spend((steps + 1) * visible.length, 'visible stroke support');
      for (let j = 0; j <= steps; j++) {
        const s = { x: p.x + ((q.x - p.x) * j) / steps, y: p.y + ((q.y - p.y) * j) / steps };
        if (!visible.some((v) => segNearest(s, v.a, v.b).d <= 0.3)) {
          supported = false;
          break;
        }
      }
    }
    if (!supported) continue;
    const rest = [...roll.slice(end), roll[0]];
    budget.spend(patch.length * (rest.length + patch.length), 'stroke intersections');
    let crosses = false;
    for (let i = 1; i < patch.length && !crosses; i++) {
      for (let j = 1; j < rest.length; j++) {
        const h = segIntersect(patch[i - 1], patch[i], rest[j - 1], rest[j]);
        if (h && dist(h.p, a.p) > 1e-6 && dist(h.p, b.p) > 1e-6) {
          crosses = true;
          break;
        }
      }
      for (let j = i + 2; j < patch.length; j++)
        if (segIntersect(patch[i - 1], patch[i], patch[j - 1], patch[j])) crosses = true;
    }
    if (!crosses) yield { patch, points: [...patch, ...roll.slice(end + 1)] };
  }
}
