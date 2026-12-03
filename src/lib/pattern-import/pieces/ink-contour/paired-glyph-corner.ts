import { WorkBudget } from '../../adapters/budget';
import { apply } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
import { bboxOf, dist, pointInPoly, segIntersect, segNearest } from '../geom';
import { cross, dot, sub, unit } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';
import { simpleOuterRing } from '../shared-outline';
import { inBox } from './own-perimeter';
import { splicePrintedSpans, type PrintedSpan } from './printed-spans';

type Print = { op: number; clip: string; axis: PtMm[] };
type Mark = { p: PtMm; clip?: string };
const register = 0.003; // Distinct PDF subpaths may round their common tip independently.
const collinear = 0.05;
const reach = 9;

function meeting(a: PtMm[], b: PtMm[], budget: WorkBudget) {
  let best = Infinity;
  let vertex: PtMm | undefined;
  let first: PtMm | undefined;
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      budget.spend(1, 'printed corner axis registration');
      const p = a[i - 1],
        q = a[i],
        r = b[j - 1],
        s = b[j];
      const intersection = segIntersect(p, q, r, s);
      const project = (v: PtMm, x: PtMm, y: PtMm) => {
        const h = segNearest(v, x, y);
        return { d: h.d, p: { x: (h.q.x + v.x) / 2, y: (h.q.y + v.y) / 2 } };
      };
      const hits = intersection
        ? [{ d: 0, p: intersection.p }]
        : [project(p, r, s), project(q, r, s), project(r, p, q), project(s, p, q)];
      for (const h of hits) {
        if (h.d > register) continue;
        if (first && dist(h.p, first) > 4 * register) return;
        first ??= h.p;
        if (h.d < best) {
          best = h.d;
          vertex = h.p;
        }
      }
    }
  }
  return vertex;
}

function arm(
  line: Print,
  vertex: PtMm,
  marks: Mark[],
  ring: PtMm[],
  snap: number,
  budget: WorkBudget,
) {
  const options = [];
  for (const end of [line.axis[0], line.axis.at(-1)!]) {
    const dir = unit(sub(end, vertex));
    const hits = marks
      .map((m) => ({ ...m, along: dot(sub(m.p, vertex), dir) }))
      .filter(
        (m) => m.along > 0 && m.along < reach && Math.abs(cross(sub(m.p, vertex), dir)) < collinear,
      )
      .sort((a, b) => a.along - b.along);
    if (hits.length < 2 || hits.at(-1)!.along - hits[0].along <= snap) continue;
    // A competing outward series invalidates this arm before choosing a ring attachment.
    options.push({ end, hits });
  }
  if (options.length !== 1) return;
  const { end, hits } = options[0];
  if (!hits.some((m) => m.clip === line.clip) || !hits.some((m) => m.clip !== line.clip)) return;
  const direction = unit(sub(end, vertex));
  if (hits.some((m) => Math.abs(cross(sub(m.p, vertex), direction)) > register)) return;
  const len = dist(end, vertex);
  let nearest = 0;
  for (let i = 1; i < line.axis.length; i++) {
    if (dist(line.axis[i], vertex) < dist(line.axis[nearest], vertex)) nearest = i;
  }
  const visible = end === line.axis[0] ? line.axis.slice(0, nearest + 1) : line.axis.slice(nearest);
  if (!visible.every((p) => segNearest(p, vertex, end).d <= register)) return;
  const extension: PtMm[] = [];
  for (const h of hits) {
    if (h.along <= len) continue;
    extension.push(h.p);
    budget.spend(ring.length, 'printed corner attachment');
    if (ring.some((p, i) => segNearest(h.p, p, ring[(i + 1) % ring.length]).d <= snap))
      return [vertex, end, ...extension];
  }
}

export function pairedGlyphCorner(
  ring: PtMm[],
  at: PtMm,
  pages: GuardPage[],
  size: string,
  file: string,
  snap: number,
) {
  const budget = new WorkBudget();
  let proposal: PrintedSpan | undefined;
  for (const page of pages) {
    if (page.pose.file !== file || !page.glyphs?.length) continue;
    const { widthMm: w, heightMm: h, toSheet: t } = page.pose;
    if (!inBox(at, bboxOf([apply(t, 0, 0), apply(t, 0, h), apply(t, w, 0), apply(t, w, h)])))
      continue;
    const lines: Print[] = [],
      marks: Mark[] = [];
    for (const g of page.glyphs) {
      if (g.size !== size) continue;
      budget.spend(g.marks.length, 'printed corner marks');
      if (g.marks.length === 1) {
        const p = apply(t, g.marks[0].x, g.marks[0].y);
        if (dist(p, at) < reach + snap) marks.push({ p, clip: g.clip });
        continue;
      }
      const clip = g.clip && page.glyphClips?.[g.clip];
      if (!g.clip || !clip || !clip.masks?.length) continue;
      const axis = g.marks
        .filter((p, i) => !i || dist(p, g.marks[i - 1]) > 1e-8)
        .map((p) => apply(t, p.x, p.y));
      if (!axis.some((p, i) => i > 0 && segNearest(at, axis[i - 1], p).d <= snap)) continue;
      budget.spend(page.strokes.length, 'printed corner source lookup');
      const src = page.strokes.find((s) => s.src.op === g.op && s.src.sub === g.sub);
      const style = src && page.styles[src.style];
      if (
        !src ||
        src.closed ||
        src.background ||
        !style?.strokeRgb ||
        style.fill ||
        style.dash?.length ||
        style.clip !== g.clip
      )
        return;
      // Use only visible consecutive parts of the original path. Never join marks across a mask.
      const all = g.marks;
      for (let i = 1; i < all.length; i++) {
        const a = all[i - 1],
          b = all[i];
        if (dist(a, b) < 1e-8) continue;
        budget.spend(src.pts.length, 'printed corner original edge');
        if (
          !src.pts.some(
            (p, k) =>
              k > 0 &&
              segNearest(a, src.pts[k - 1], p).d < 1e-8 &&
              segNearest(b, src.pts[k - 1], p).d < 1e-8,
          )
        )
          return;
        for (const mask of clip.masks) {
          budget.spend(mask.length, 'printed corner visibility');
          if (
            !pointInPoly(a, mask) ||
            !pointInPoly(b, mask) ||
            mask.some((p, k) => segIntersect(a, b, p, mask[(k + 1) % mask.length]))
          )
            return;
        }
      }
      lines.push({ op: g.op, clip: g.clip, axis });
    }
    if (lines.length < 2) continue;
    if (lines.length !== 2 || lines[0].clip === lines[1].clip || proposal) return;
    const vertex = meeting(lines[0].axis, lines[1].axis, budget);
    if (!vertex || dist(vertex, at) > snap) return;
    const a = arm(lines[0], vertex, marks, ring, snap, budget),
      b = arm(lines[1], vertex, marks, ring, snap, budget);
    if (!a || !b || Math.abs(cross(unit(sub(a[1], vertex)), unit(sub(b[1], vertex)))) < 0.2) return;
    proposal = {
      points: [...a.reverse(), ...b.slice(1)],
      page: page.pose.page,
      ops: lines.map((l) => l.op),
    };
  }
  if (!proposal) return;
  const fixed = splicePrintedSpans(ring, [proposal], snap);
  if (!fixed.spans.length) return;
  budget.spend(fixed.points.length ** 2 / 2, 'printed corner topology');
  if (simpleOuterRing(fixed.points)) return fixed.points;
}
