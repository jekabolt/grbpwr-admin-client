import { ringSelfIntersects } from 'lib/fusing-dxf/spline';
import { WorkBudget } from '../../adapters/budget';
import { apply, invert } from '../../adapters/raster/affine';
import type { Affine, BoxMm, IRPath, PtMm } from '../../types';
import { bboxOf, dist, segNearest, signedArea } from '../geom';
import { polygonPen, type GuardPage } from '../guard/pdf-ink';
import { visibleEdges } from '../source-visibility';

const searchMm = 1;
const registrationMm = 0.003;
type Segment = { a: PtMm; b: PtMm };
type Interval = [number, number];
type Stroke = { segments: Segment[]; pen?: string; gap: number; corner?: PtMm; clip: BoxMm };
type Run = Stroke[];

function lerp(a: PtMm, b: PtMm, t: number) {
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

// Intersect the interval 'range' along a line with a scalar slab.
function slab(range: Interval, value: number, slope: number, lo: number, hi: number) {
  if (slope === 0) return lo <= value && value <= hi;
  const x = (lo - value) / slope,
    y = (hi - value) / slope;
  range[0] = Math.max(range[0], Math.min(x, y));
  range[1] = Math.min(range[1], Math.max(x, y));
  return range[0] <= range[1];
}

function uncovered(spans: Interval[], length: number) {
  spans.sort((a, b) => a[0] - b[0]);
  let end = 0,
    gap = 0;
  for (const [lo, hi] of spans) {
    gap = Math.max(gap, lo - end);
    end = Math.max(end, hi);
  }
  return Math.max(gap, length - end);
}

// Test the entire source segment against the union of the 1 mm capsules of the
// guide edges. Sampling only the endpoints would accept shortcuts across bends.
export function followsGuide(a: PtMm, b: PtMm, ring: PtMm[], budget: WorkBudget) {
  budget.spend(ring.length, 'native polygon guide edges');
  const length = dist(a, b);
  if (!length) return false;
  const dx = (b.x - a.x) / length,
    dy = (b.y - a.y) / length;
  const spans: Interval[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length];
    if (
      Math.max(p.x, q.x) + searchMm < Math.min(a.x, b.x) ||
      Math.min(p.x, q.x) - searchMm > Math.max(a.x, b.x) ||
      Math.max(p.y, q.y) + searchMm < Math.min(a.y, b.y) ||
      Math.min(p.y, q.y) - searchMm > Math.max(a.y, b.y)
    )
      continue;
    const px = a.x - p.x,
      py = a.y - p.y;
    const lateral = px * dy - py * dx;
    if (Math.abs(lateral) <= searchMm) {
      const centre = -(px * dx + py * dy),
        half = Math.sqrt(Math.max(0, searchMm ** 2 - lateral ** 2));
      spans.push([centre - half, centre + half]);
    }
    const edge = dist(p, q);
    if (!edge) continue;
    const ux = (q.x - p.x) / edge,
      uy = (q.y - p.y) / edge,
      span: Interval = [0, length];
    if (
      slab(span, px * ux + py * uy, dx * ux + dy * uy, 0, edge) &&
      slab(span, px * uy - py * ux, dx * uy - dy * ux, -searchMm, searchMm)
    ) {
      if (span[0] === 0 && span[1] === length) return true;
      spans.push(span);
    }
  }
  // Restrict both circular end caps and edge spans to the tested segment.
  return (
    uncovered(
      spans.filter((s) => s[1] >= 0 && s[0] <= length),
      length,
    ) <= 1e-8
  );
}

const penCache = new WeakMap<GuardPage, Map<number, string | undefined>>();
function sourceStroke(
  page: GuardPage,
  path: IRPath,
  ring: PtMm[],
  bounds: BoxMm,
  frame: BoxMm,
  budget: WorkBudget,
): Stroke | undefined {
  const paint = page.polygonPaint!;
  const pts = path.pts;
  if (
    path.closed ||
    path.background ||
    path.unknownPaint ||
    !paint.straight.has(path.id) ||
    pts.length < 2 ||
    pts.length > 3
  )
    return;
  if (
    pts.every((p) => p.x < bounds.minX) ||
    pts.every((p) => p.x > bounds.maxX) ||
    pts.every((p) => p.y < bounds.minY) ||
    pts.every((p) => p.y > bounds.maxY)
  )
    return;
  const style = page.styles[path.style];
  if (!style?.strokeRgb || style.fill) return;
  const known = style.clip ? paint.clips?.[style.clip] : undefined;
  if (style.clip && known?.masks?.length !== 0) return;
  const clip = known
    ? {
        minX: Math.max(frame.minX, known.box.minX),
        minY: Math.max(frame.minY, known.box.minY),
        maxX: Math.min(frame.maxX, known.box.maxX),
        maxY: Math.min(frame.maxY, known.box.maxY),
      }
    : frame;
  const visibility = visibleEdges(pts, clip, false);
  if (!visibility) return;
  const mat = page.pose.toSheet,
    sheet = pts.map((p) => apply(mat, p.x, p.y)),
    segments: Segment[] = [];
  for (const [lo, hi] of visibility === true ? [[0, pts.length - 1]] : visibility) {
    for (let i = Math.floor(lo); i < Math.ceil(hi); i++) {
      const a = lerp(sheet[i], sheet[i + 1], Math.max(i, lo) - i);
      const b = lerp(sheet[i], sheet[i + 1], Math.min(i + 1, hi) - i);
      if (!followsGuide(a, b, ring, budget)) return;
      segments.push({ a, b });
    }
  }
  if (!segments.length) return;
  let cache = penCache.get(page);
  if (!cache) {
    cache = new Map();
    penCache.set(page, cache);
  }
  if (!cache.has(path.style)) {
    const keys = page.printedDashes ?? [];
    const n = style.dash?.length ?? 0;
    budget.spend(keys.length * (1 + n * n), 'native polygon pen rotations');
    cache.set(path.style, polygonPen(style, keys));
  }
  const pen = cache.get(path.style);
  const localLength = dist(pts[0], pts[1]);
  const scale = localLength ? dist(sheet[0], sheet[1]) / localLength : 0;
  const gap = (style.dash ?? []).reduce((max, v, i) => (i % 2 ? Math.max(max, v) : max), 0) * scale;
  const corner =
    visibility === true && pts.length === 3 && !style.dash?.length ? sheet[1] : undefined;
  return { segments, pen, gap, corner, clip };
}

function sameFrame(a: BoxMm, b: BoxMm) {
  return a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY;
}

function localRun(
  page: GuardPage,
  ring: PtMm[],
  label: string,
  local: PtMm[],
  inv: Affine,
  frame: BoxMm,
  budget: WorkBudget,
): Run | undefined {
  const { polygonPaint } = page;
  if (!polygonPaint || !page.printedDashes?.some((p) => p.size === label)) return;
  const box = bboxOf(local);
  // A circular search band on the sheet transforms into an ellipse on the page.
  const mx = searchMm * Math.hypot(inv.a, inv.c),
    my = searchMm * Math.hypot(inv.b, inv.d);
  const bounds = {
    minX: box.minX - mx,
    maxX: box.maxX + mx,
    minY: box.minY - my,
    maxY: box.maxY + my,
  };
  budget.spend(polygonPaint.paths.length, 'native polygon source operations');
  let group: Run = [],
    chosen: Run | undefined;
  const finish = () => {
    if (group.some((s) => s.pen === label)) {
      if (chosen || group.some((s) => s.pen && s.pen !== label)) return false;
      chosen = group;
    }
    group = [];
    return true;
  };
  for (const path of polygonPaint.paths) {
    const stroke = sourceStroke(page, path, ring, bounds, frame, budget);
    if (group.length && (!stroke || !sameFrame(group[0].clip, stroke.clip)) && !finish()) return;
    if (stroke) group.push(stroke);
  }
  if (!finish()) return;
  return chosen;
}

function provesEdge(a: PtMm, b: PtMm, runs: Run[], accepted: Set<Segment>, budget: WorkBudget) {
  const len = dist(a, b);
  if (len <= registrationMm) return false;
  const spans: Interval[] = [],
    ownedByTile: Interval[][] = [];
  let allowance = 0;
  for (const run of runs) {
    const owned: Interval[] = [];
    let present = false;
    for (const stroke of run)
      for (const segment of stroke.segments) {
        budget.spend(1, 'native polygon side intervals');
        const lo = segNearest(segment.a, a, b),
          hi = segNearest(segment.b, a, b);
        if (lo.d > registrationMm || hi.d > registrationMm || lo.u === hi.u) continue;
        const span: Interval = [len * Math.min(lo.u, hi.u), len * Math.max(lo.u, hi.u)];
        accepted.add(segment);
        spans.push(span);
        present = true;
        if (stroke.pen) {
          owned.push(span);
          allowance = Math.max(allowance, stroke.gap);
        }
      }
    if (present) {
      if (!owned.length) return false;
      ownedByTile.push(owned);
    }
  }
  if (!ownedByTile.length || uncovered(spans, len) > allowance + registrationMm) return false;
  // Tile numbering need not follow this side of the outline. Link its pages
  // only across a positive overlap of the two independently attributed strokes.
  const linked = new Set([0]),
    pending = [0];
  while (pending.length) {
    const from = pending.pop()!;
    for (let i = 0; i < ownedByTile.length; i++) {
      if (linked.has(i)) continue;
      budget.spend(
        ownedByTile[from].length * ownedByTile[i].length,
        'native polygon tile overlaps',
      );
      if (
        ownedByTile[from].some((x) =>
          ownedByTile[i].some((y) => Math.min(x[1], y[1]) - Math.max(x[0], y[0]) > registrationMm),
        )
      ) {
        linked.add(i);
        pending.push(i);
      }
    }
  }
  return linked.size === ownedByTile.length;
}

export function restoreNativePolygon(
  ring: PtMm[],
  pages: GuardPage[],
  size: string,
  file?: string,
): PtMm[] | undefined {
  if (ring.length < 3 || (!file && new Set(pages.map((p) => p.pose.file)).size !== 1)) return;
  const budget = new WorkBudget();
  try {
    const runs: Run[] = [];
    for (const page of pages) {
      if (file && page.pose.file !== file) continue;
      const pose = page.pose;
      const mat = pose.toSheet;
      if (Math.abs(mat.a * mat.d - mat.b * mat.c) < 1e-15) return;
      const inv = invert(mat);
      budget.spend(ring.length, 'native polygon tile selection');
      const local = ring.map((p) => apply(inv, p.x, p.y));
      const frame = { minX: 0, minY: 0, maxX: pose.widthMm, maxY: pose.heightMm };
      if (!visibleEdges(local, frame)) continue;
      const run = localRun(page, ring, size, local, inv, frame, budget);
      if (!run?.length) return;
      runs.push(run);
    }
    const corners = runs.flatMap((run) => run.flatMap((s) => (s.corner ? [s.corner] : [])));
    if (corners.length < 3) return;
    const station = (p: PtMm) => {
      let best = Infinity,
        at = 0;
      for (let i = 0; i < ring.length; i++) {
        const hit = segNearest(p, ring[i], ring[(i + 1) % ring.length]);
        if (hit.d < best) {
          best = hit.d;
          at = i + hit.u;
        }
      }
      return at;
    };
    budget.spend(corners.length * ring.length + corners.length ** 2, 'native polygon corner order');
    const vertices = corners
      .map((p) => ({ p, at: station(p) }))
      .sort((a, b) => a.at - b.at)
      .map((v) => v.p);
    if (!signedArea(vertices) || ringSelfIntersects(vertices)) return;
    const accepted = new Set<Segment>();
    if (
      !vertices.every((a, i) =>
        provesEdge(a, vertices[(i + 1) % vertices.length], runs, accepted, budget),
      )
    )
      return;
    if (!runs.every((run) => run.every((s) => s.segments.every((seg) => accepted.has(seg)))))
      return;
    if (
      !ring.every(
        (a, i) =>
          dist(a, ring[(i + 1) % ring.length]) === 0 ||
          followsGuide(a, ring[(i + 1) % ring.length], vertices, budget),
      )
    )
      return;
    return vertices;
  } catch (error) {
    if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
  }
}
