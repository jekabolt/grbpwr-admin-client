import { apply, invert } from '../../adapters/raster/affine';
import { srcKey } from '../../clean';
import type { IRPath, PieceCandidate, PtMm, Sheet, ChainSet, Style } from '../../types';
import { COORD_IDENTITY_MM as same, dist, pointInPoly, segIntersect, segNearest } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';
import { fragmentReview } from './fragment-review';

type Source = NonNullable<PieceCandidate['printedFragmentSources']>[number];
type Arm = { quad: PtMm[]; paths: IRPath[] };
const mid = (a: PtMm, b: PtMm) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const at = (a: PtMm, b: PtMm, t: number) => ({
  x: a.x + t * (b.x - a.x),
  y: a.y + t * (b.y - a.y),
});

// Work with the painted cross-section. The midpoint of the clip edge itself can be in white.
function contact(arm: Arm, a: PtMm, b: PtMm) {
  const edges = arm.paths.flatMap((p) => {
    const on = (p.visibleFill ?? p.pts).filter((v) => segNearest(v, a, b).d < 1e-6);
    return on.length ? [on] : [];
  });
  if (edges.length !== 1 || edges[0].length !== 2 || dist(edges[0][0], edges[0][1]) <= same) return;
  return mid(edges[0][0], edges[0][1]);
}

function paintedAxis(v: PtMm, end: PtMm, polygon: PtMm[]) {
  const cuts = [0, 1];
  polygon.forEach((p, i) => {
    const hit = segIntersect(v, end, p, polygon[(i + 1) % polygon.length]);
    if (hit && hit.t > 0 && hit.t < 1) cuts.push(hit.t);
  });
  cuts.sort((a, b) => a - b);
  const spans: PtMm[][] = [];
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1],
      hi = cuts[i];
    if (hi - lo < 1e-8 || !pointInPoly(at(v, end, (lo + hi) / 2), polygon)) continue;
    const steps = Math.max(1, Math.ceil(dist(v, end) * (hi - lo)));
    spans.push(
      Array.from({ length: steps + 1 }, (_, j) => at(v, end, lo + ((hi - lo) * j) / steps)),
    );
  }
  return spans;
}

/** Recover visible, unsigned ink between two named source dashes of this open gap.
 * Keep earlier size assignments and operator decisions. This is local evidence for
 * the draft only. It never names a whole PDF row or promotes a ring to verified. */
export function clippedGapInk(
  c: PieceCandidate,
  size: string,
  pages: GuardPage[],
  sheet: Sheet,
  set: ChainSet,
): Source[] {
  const gaps = c.stretchLine?.gaps.filter((g) => !g.closed && !g.grade && g.bends);
  const refs = c.printedFragmentSources;
  if (!gaps?.length || !refs?.length || !pages.length || sheet.holes?.length) return [];
  const review = fragmentReview(set);
  const bySource = new Map(sheet.paths.map((p) => [srcKey(p.src), p]));
  const permitted = (p: IRPath) => {
    const physical = bySource.get(srcKey(p.src));
    return (
      physical && !physical.background && !physical.unknownPaint && !review.touched(physical.id)
    );
  };
  const out: Source[] = [];
  for (const gap of gaps) {
    const ends = [gap.from, gap.to];
    const sources: Source[][] = ends.map((q) =>
      refs.filter(
        (r) =>
          !r.sampleSize &&
          r.line.length >= 2 &&
          [r.line[0], r.line.at(-1)!].some((p) => dist(p, q) < same),
      ),
    );
    if (sources.some((r) => r.length !== 1)) continue;
    const [s, t] = sources.map((r) => r[0].src);
    if (s.file !== t.file || s.page !== t.page || review.hasBinding(size, s.file)) continue;
    const page: GuardPage | undefined = pages.find(
      (pg) => pg.pose.file === s.file && pg.pose.page === s.page,
    );
    const ir = page?.symbolic?.page,
      period = page?.symbolic?.tiles.find((v) => v.size === size)?.period;
    if (!page || !ir || !period) continue;
    const tf = page.pose.toSheet,
      inv = invert(tf),
      local = ends.map((q) => apply(inv, q.x, q.y));
    const named = page.glyphs ?? [];
    const anchors = [s, t].map((src) =>
      named.find(
        (g) => g.op === src.op && g.sub === src.sub && g.size === size && g.marks.length >= 2,
      ),
    );
    if (
      !anchors[0] ||
      !anchors[1] ||
      ![s, t].every((src) => {
        const p = bySource.get(srcKey(src));
        return p && permitted(p);
      })
    )
      continue;
    const anchorPaint = [s, t].map((src) => {
      const path = ir.paths.find((p) => p.src.op === src.op && p.src.sub === src.sub);
      const style = path && ir.styles[path.style];
      return style?.fill && style.widthMm === 0 && style.strokeRgb
        ? style.strokeRgb.join(',')
        : undefined;
    });
    if (!anchorPaint[0] || anchorPaint[0] !== anchorPaint[1]) continue;
    const clips = new Map<string, Arm>();
    for (const p of ir.paths) {
      const style: Style = ir.styles[p.style];
      const quad = style.clipQuad,
        id = style.clip;
      if (!id || quad?.length !== 4) continue;
      const masks = ir.glyphClips?.[id]?.masks;
      if (
        masks?.length !== 1 ||
        masks[0].length !== 4 ||
        !quad.every((q) => masks[0].some((v) => dist(q, v) < 1e-8))
      )
        continue;
      if (!quad.some((q) => local.some((v) => dist(q, v) <= period))) continue;
      const arm: Arm = clips.get(id) ?? { quad, paths: [] };
      arm.paths.push(p);
      clips.set(id, arm);
    }
    const arms = [...clips.values()].filter((a) =>
      a.paths.every(
        (p) =>
          p.closed &&
          ir.styles[p.style].fill &&
          ir.styles[p.style].widthMm === 0 &&
          ir.styles[p.style].strokeRgb?.join(',') === anchorPaint[0] &&
          !p.unknownFill &&
          !p.unknownPaint &&
          permitted(p),
      ),
    );
    const candidates: Source[][] = [];
    const edges = new Map<string, { a: PtMm; b: PtMm; arms: Arm[] }>();
    for (const arm of arms) {
      arm.quad.forEach((a, i) => {
        const b = arm.quad[(i + 1) % 4];
        const key = [a.x + ',' + a.y, b.x + ',' + b.y].sort().join('/');
        const edge = edges.get(key) ?? { a, b, arms: [] };
        edge.arms.push(arm);
        edges.set(key, edge);
      });
    }
    for (const { a, b, arms: partners } of edges.values()) {
      if (partners.length !== 2) continue;
      const [left, right] = partners;
      const common = [a, b];
      const x = contact(left, a, b),
        y = contact(right, a, b);
      if (!x || !y || dist(x, y) > same) continue;
      const vertex = mid(x, y);
      const additions: Source[] = [];
      const owners = [left, right].map((arm) => {
        const far = arm.quad.filter((p) => !common.some((q) => dist(q, p) < 1e-8));
        if (far.length !== 2) return -1;
        const end = mid(far[0], far[1]),
          length = dist(vertex, end);
        if (length <= same) return -1;
        const dx = (end.x - vertex.x) / length,
          dy = (end.y - vertex.y) / length;
        const side = (p: PtMm) => Math.abs((p.x - end.x) * dy - (p.y - end.y) * dx);
        const along = (p: PtMm) => (p.x - end.x) * dx + (p.y - end.y) * dy;
        const continues = (g: (typeof named)[number]) =>
          g.marks.length >= 2 &&
          g.marks.every((p) => side(p) <= same && along(p) >= -same) &&
          g.marks.some((p) => along(p) <= period);
        if (named.some((g) => g.size && g.size !== size && continues(g))) return -1;
        const hits = anchors.flatMap((g, k) =>
          g &&
          continues(g) &&
          side(local[k]) <= same &&
          along(local[k]) >= -same &&
          along(local[k]) <= period
            ? [k]
            : [],
        );
        if (hits.length !== 1) return -1;
        const n = additions.length;
        for (const p of arm.paths) {
          if (named.some((g) => g.op === p.src.op && g.sub === p.src.sub && g.size)) continue;
          const spans = paintedAxis(vertex, end, p.visibleFill ?? p.pts);
          if (spans.length !== 1) continue;
          const line = spans[0].map((q) => apply(tf, q.x, q.y));
          additions.push({ src: p.src, from: 0, to: p.pts.length, line });
        }
        // Both arms must supply ink right up to the join.
        return additions
          .slice(n)
          .some((r) => dist(r.line[0], apply(tf, vertex.x, vertex.y)) <= same)
          ? hits[0]
          : -1;
      });
      if (owners.includes(0) && owners.includes(1)) candidates.push(additions);
    }
    if (candidates.length === 1) out.push(...candidates[0]);
  }
  return out;
}
