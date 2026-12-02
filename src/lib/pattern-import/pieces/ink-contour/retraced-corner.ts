import { WorkBudget } from '../../adapters/budget';
import { apply, invert } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
import { printedMitre } from '../clipped-mark-loop';
import { bboxOf, dist, retracedTips, segNearest } from '../geom';
import { selfIntersects } from '../gfit/checks';
import { dot, sub, unit } from '../grade/vec';
import { nativeRetraceCorners, type GuardPage } from '../guard/pdf-ink';

type Corner = NonNullable<ReturnType<typeof printedMitre>>;
const reach = 8;
const registration = 0.001;

function clippedCorners(page: GuardPage, label: string, near: PtMm) {
  const groups = new Map<string, PtMm[][]>();
  for (const glyph of page.glyphs ?? []) {
    if (glyph.size !== label || !glyph.clip || !glyph.marks.some((p) => dist(p, near) < 2 * reach))
      continue;
    const marks = groups.get(glyph.clip) ?? [];
    marks.push(glyph.marks);
    groups.set(glyph.clip, marks);
  }
  const arms = [...groups].flatMap(([clip, marks]) => {
    const masks = page.glyphClips?.[clip]?.masks;
    if (
      masks?.length !== 1 ||
      masks[0].length !== 4 ||
      !masks[0].some((p) => dist(p, near) < reach)
    )
      return [];
    return [{ quad: masks[0], marks }];
  });
  const result: Corner[] = [];
  const budget = new WorkBudget();
  for (let i = 0; i < arms.length; i++)
    for (let j = i + 1; j < arms.length; j++) {
      budget.spend(1, 'local printed corner masks');
      const a = arms[i],
        b = arms[j],
        corner = printedMitre(a.quad, b.quad);
      if (!corner || dist(corner.vertex, near) > reach) continue;
      const supports = (marks: PtMm[][], end: PtMm) => {
        let first: PtMm | undefined;
        for (const glyph of marks) {
          const hit = glyph.find((p) => segNearest(p, corner.vertex, end).d <= 0.3);
          if (!hit) continue;
          if (first && dist(hit, first) > 0.3) return true;
          first ??= hit;
        }
        return false;
      };
      if (supports(a.marks, corner.entry) && supports(b.marks, corner.exit)) result.push(corner);
    }
  return result;
}

/** The two remaining anchors must continue distinct arms of a size-owned turn. */
export function restoreRetracedCorner(
  ring: PtMm[],
  pages: GuardPage[],
  label: string,
  file?: string,
  derived?: { pts: PtMm[] }[],
  snap = 0,
) {
  const closed = ring.length > 1 && dist(ring[0], ring[ring.length - 1]) === 0;
  const n = ring.length - Number(closed);
  if (n < 4) return;
  const tips = [...retracedTips(ring, n)];
  if (!tips.length) return;
  const index = tips[0],
    at = ring[index];
  if (tips.length !== 1 || (!file && new Set(pages.map((page) => page.pose.file)).size > 1))
    return { at };
  const wrap = (i: number) => (i + n) % n;
  const before = dist(ring[wrap(index - 1)], at) < dist(ring[wrap(index + 1)], at);
  const omit = wrap(index + (before ? -1 : 1));
  if (dist(ring[omit], at) > reach) return { at };
  const left = ring[wrap(index - (before ? 2 : 1))],
    right = ring[wrap(index + (before ? 1 : 2))];
  const vertices: PtMm[] = [];
  for (const page of pages) {
    if (file && page.pose.file !== file) continue;
    const mat = page.pose.toSheet,
      local = apply(invert(mat), at.x, at.y);
    if (
      local.x < -reach ||
      local.y < -reach ||
      local.x > page.pose.widthMm + reach ||
      local.y > page.pose.heightMm + reach
    )
      continue;
    let turns: Corner[];
    try {
      turns = [
        ...nativeRetraceCorners(page, label, local, reach),
        ...clippedCorners(page, label, local),
      ];
    } catch (error) {
      if (error instanceof Error && error.name === 'InputTooLarge') return { at };
      throw error;
    }
    for (const c of turns) {
      const convert = (p: PtMm) => apply(mat, p.x, p.y);
      const vertex = convert(c.vertex),
        ends = [convert(c.entry), convert(c.exit)];
      if (dist(vertex, at) > reach) continue;
      const follows = (p: PtMm, end: PtMm) => {
        const u = unit(sub(end, vertex)),
          v = sub(p, vertex);
        return dot(u, unit(v)) > 0.99 && Math.abs(u.x * v.y - u.y * v.x) <= 0.3;
      };
      if (
        (follows(left, ends[0]) && follows(right, ends[1])) ||
        (follows(left, ends[1]) && follows(right, ends[0]))
      )
        vertices.push(vertex);
    }
  }
  const vertex = vertices[0];
  if (!vertex || vertices.some((p) => dist(p, vertex) > registration)) return { at };
  // The recorded grade or bridge may support another part of this outline.
  // Both the old and new segments lie inside this box, including their end anchors.
  if (derived?.length) {
    const patch = bboxOf([left, right, at, ring[omit], vertex]);
    for (const edge of derived) {
      const box = bboxOf(edge.pts);
      if (
        box.maxX >= patch.minX - snap &&
        box.minX <= patch.maxX + snap &&
        box.maxY >= patch.minY - snap &&
        box.minY <= patch.maxY + snap
      )
        return { at };
    }
  }
  const points = ring
    .slice(0, n)
    .flatMap((p, i) =>
      i === omit ? [] : [i === index && dist(at, vertex) > registration ? vertex : p],
    );
  if (points.length < 3 || selfIntersects(points) || retracedTips(points, points.length).size)
    return { at };
  if (closed) points.push(points[0]);
  return { at, points };
}
