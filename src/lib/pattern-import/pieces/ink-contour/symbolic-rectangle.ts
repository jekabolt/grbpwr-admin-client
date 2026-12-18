import { apply } from '../../adapters/raster/affine';
import { WorkBudget } from '../../adapters/budget';
import { glyphsOf, symbolShape, type Tile } from '../../sizes/printed-glyph';
import { fitMotif } from '../../sizes/symbol-motif';
import type { PtMm } from '../../types';
import { visibleArm } from './symbolic-arm';
import { followsGuide } from './native-polygon';
import { bboxOf, dist, segNearest } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';

type Frame = (p: PtMm) => PtMm;
function tileCorners(page: GuardPage, project: Frame) {
  return [
    { x: 0, y: 0 },
    { x: page.pose.widthMm, y: 0 },
    { x: page.pose.widthMm, y: page.pose.heightMm },
    { x: 0, y: page.pose.heightMm },
  ].map(project);
}
function read(page: GuardPage, sheet: Frame, frame: PtMm[]) {
  const { page: ir, tiles } = page.symbolic!;
  const marks = glyphsOf(ir).map((g) => {
    const clip = ir.styles[g.path.style].clip;
    return {
      shape: symbolShape(g, ir.glyphCurves?.[g.path.id]),
      c: sheet(g.c),
      clip,
      op: g.path.src.op,
      path: g.path,
      masks: clip ? ir.glyphClips?.[clip]?.masks : [],
    };
  });
  const groups = new Map<string, typeof marks>();
  for (const m of marks)
    if (m.clip && m.masks?.length === 1) {
      const g = groups.get(m.clip) ?? [];
      g.push(m);
      groups.set(m.clip, g);
    }
  const arms = [...groups].flatMap(([clip, group]) => {
    const mask = group[0].masks![0].map(sheet);
    if (mask.length !== 4 || group.some((m) => m.path.background || m.path.unknownPaint)) return [];
    const box = ir.glyphClips![clip].box;
    return [{ clip, mask, group, localMask: group[0].masks![0], box }];
  });
  const counts = new Map<string, number>();
  for (const path of ir.paths) {
    const clip = ir.styles[path.style]?.clip;
    if (clip && groups.has(clip)) counts.set(clip, (counts.get(clip) ?? 0) + 1);
  }
  return {
    marks,
    paths: ir.paths,
    ordinal: new Map(ir.paths.map((path, i) => [path, i])),
    styles: ir.styles,
    clips: ir.glyphClips,
    arms: arms.filter((a) => counts.get(a.clip) === a.group.length),
    frame,
    tiles,
    sheet,
  };
}
type Evidence = ReturnType<typeof read>;
type Mark = Evidence['marks'][number];
type Series = {
  axis: 0 | 1;
  transverse: number[];
  margins: Mark[];
  marks: Mark[];
  page: Evidence;
  lo: number;
  hi: number;
};
const cache = new WeakMap<GuardPage, Evidence>();
const axes = ['x', 'y'] as const;
function matchSizeMotif(
  marks: Mark[],
  page: Evidence,
  label: string,
  axis: 0 | 1,
  repeats: number,
  budget: WorkBudget,
) {
  if (marks.some((m) => m.path.background || m.path.unknownPaint)) return;
  const tile = page.tiles.find((t) => t.size === label);
  if (!tile?.template) return;
  const ordered = [...marks].sort((a, b) => a.c[axes[axis]] - b.c[axes[axis]]);
  const shapes = ordered.map((m) => m.shape),
    count = shapes.reduce((sum, m) => sum + m.points.length, 0);
  function tryTile(candidate: Tile) {
    budget.spend(count * candidate.slots.length * 2, 'symbolic size motif');
    return fitMotif(shapes, candidate, repeats);
  }
  const fit = tryTile(tile);
  if (!fit || page.tiles.some((t) => t.size !== label && tryTile(t))) return;
  // The same anchor or control point has the same transverse coordinate in
  // every period of a straight row, irrespective of phase or longitudinal scale.
  const transverse = tile.template.flatMap((mark) =>
    mark.points.map((p) => page.sheet(fit.transform(p))[axes[1 - axis]]),
  );
  return { ordered, fit, transverse };
}
function sameMark(a: Evidence, m: Mark, b: Evidence, q: Mark) {
  return (
    dist(m.c, q.c) < 0.001 &&
    m.shape.type === q.shape.type &&
    m.shape.closed === q.shape.closed &&
    m.shape.cap === q.shape.cap &&
    m.shape.anchors === q.shape.anchors &&
    Math.abs((m.shape.width ?? 0) - (q.shape.width ?? 0)) < 0.001 &&
    m.shape.points.length === q.shape.points.length &&
    m.shape.points.every((p, i) => dist(a.sheet(p), b.sheet(q.shape.points[i])) < 0.001)
  );
}
function sides(
  pages: Evidence[],
  axis: 0 | 1,
  start: number,
  end: number,
  normal: number,
  label: string,
  budget: WorkBudget,
) {
  const u = axes[axis],
    v = axes[1 - axis],
    parts: Series[] = [];
  for (const page of pages) {
    const crossings = page.frame.flatMap((p, i) => {
      const q = page.frame[(i + 1) % 4];
      if (p[v] === q[v]) return Math.abs(normal - p[v]) < 0.001 ? [p[u], q[u]] : [];
      const k = (normal - p[v]) / (q[v] - p[v]);
      return k >= 0 && k <= 1 ? [p[u] + k * (q[u] - p[u])] : [];
    });
    if (crossings.length < 2) continue;
    const limits = [Math.min(...crossings), Math.max(...crossings)];
    const lo = Math.max(limits[0], start),
      hi = Math.min(limits[1], end);
    if (hi <= lo) continue;
    const period = page.tiles.find((tile) => tile.size === label)!.period;
    const marks = page.marks.filter(
      (m) =>
        m.masks?.length === 0 &&
        Math.abs(m.c[v] - normal) < 0.65 &&
        m.c[u] > lo + 0.6 &&
        m.c[u] < hi - 0.6,
    );
    let group: Mark[] = [];
    const found: Series[] = [];
    function finish() {
      if (group.length < 3) return;
      const match = matchSizeMotif(group, page, label, axis, 2, budget);
      if (!match) return;
      const tile = page.tiles.find((t) => t.size === label)!,
        n = tile.slots.length;
      // A tile boundary can omit early/late operations from the marginal
      // repeat. Every glyph, including those margins, passed the full affine
      // fit above. Compare like phase in paint order across interior repeats.
      const interior = group.length >= 4 * n ? group.slice(n, -n) : group;
      const step = interior[n].c[u] - interior[0].c[u];
      if (interior.slice(n).some((m, i) => Math.abs(m.c[u] - interior[i].c[u] - step) > 0.01))
        return;
      const owned = new Set(group.map((m) => m.path));
      const firstOp = group[0].op,
        lastOp = group.at(-1)!.op;
      // Preserve an intervening stroke (e.g. a notch cut into the side).
      // At the tile edge the neighbouring print supplies the complete series.
      budget.spend(page.paths.length, 'symbolic side paint order');
      const extra = page.paths.filter((path) => {
        if (path.src.op < firstOp || path.src.op > lastOp || owned.has(path)) return false;
        return path.pts.some((p) => {
          const q = page.sheet(p);
          return q[u] > lo + 0.6 && q[u] < hi - 0.6 && Math.abs(q[v] - normal) < 2;
        });
      });
      const margins = extra.map((path) => page.marks.find((m) => m.path === path));
      if (
        !margins.every(
          (m): m is Mark => !!m && (m.c[u] < limits[0] + 0.61 || m.c[u] > limits[1] - 0.61),
        )
      )
        return;
      const positions = group.map((m) => m.c[u]),
        first = Math.min(...positions),
        last = Math.max(...positions);
      if (first - lo > 2 * Math.abs(step) || hi - last > 2 * Math.abs(step)) return;
      found.push({
        axis,
        transverse: match.transverse,
        margins,
        marks: group,
        page,
        lo: first,
        hi: last,
      });
    }
    for (const m of marks) {
      const prev = group.at(-1);
      const interrupted =
        prev &&
        page.paths
          .slice(page.ordinal.get(prev.path)! + 1, page.ordinal.get(m.path)!)
          .some((path) => {
            const pts = path.pts.map(page.sheet);
            return (
              page.styles[path.style].clip !== m.clip ||
              pts.every((q) => q[v] > normal + 0.65) ||
              pts.every((q) => q[v] < normal - 0.65)
            );
          });
      if (prev && (m.clip !== prev.clip || interrupted || dist(m.c, prev.c) > 3.2 * period)) {
        finish();
        group = [];
      }
      group.push(m);
    }
    finish();
    if (found.length > 1) return;
    parts.push(...found);
  }
  parts.sort((a, b) => a.lo - b.lo);
  if (!parts.length) return;
  // Tile overlap must reproduce the same glyphs in registered sheet coordinates.
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1],
      b = parts[i];
    const matches = a.marks.filter((m) => b.marks.some((q) => sameMark(a.page, m, b.page, q)));
    if (matches.length < 2) return;
  }
  // Every clipped glyph must have a whole, registered copy in the print of
  // the same side on the neighbouring tile. A hidden series cannot own a side.
  for (const part of parts) {
    const clipped = part.marks.filter((m) => !m.path.visibleMotif);
    for (const m of [...part.margins, ...clipped]) {
      if (
        !parts.some(
          (other) =>
            other !== part &&
            other.marks.some((q) => q.path.visibleMotif && sameMark(part.page, m, other.page, q)),
        )
      )
        return;
    }
  }
  const first = parts[0],
    last = parts[parts.length - 1],
    period = first.page.tiles.find((t) => t.size === label)!.period;
  if (first.lo - start > 3.2 * period || end - last.hi > 3.2 * period) return;
  return parts;
}
function corner(
  guide: PtMm,
  pages: Evidence[],
  label: string,
  budget: WorkBudget,
  sideRuns: Series[][],
) {
  const hits: PtMm[] = [];
  for (const page of pages) {
    const runs = sideRuns.flat().filter((r) => r.page === page);
    if (!runs.length) continue;
    const last = Math.max(...runs.map((r) => r.marks.at(-1)!.op));
    const next =
      page.marks.find(
        (m) =>
          m.op > last &&
          m.masks?.length === 0 &&
          !sideRuns.some(
            (side) =>
              side.some((r) => r.page === page && r.marks[0].clip === m.clip) &&
              side.some(
                (r) =>
                  r.page !== page &&
                  r.marks.some((q) => q.path.visibleMotif && sameMark(page, m, r.page, q)),
              ),
          ),
      )?.op ?? Infinity;
    const arms = page.arms.filter(
      (a) =>
        a.group[0].op > last && a.group.at(-1)!.op < next && a.mask.some((p) => dist(p, guide) < 4),
    );
    budget.spend(arms.length ** 2, 'symbolic corner masks');
    for (let i = 0; i < arms.length; i++)
      for (let j = i + 1; j < arms.length; j++) {
        const a = arms[i],
          b = arms[j];
        const shared = a.mask.filter((p) => b.mask.some((q) => dist(p, q) < 0.003));
        if (shared.length !== 2) continue;
        const v = { x: (shared[0].x + shared[1].x) / 2, y: (shared[0].y + shared[1].y) / 2 };
        if (dist(v, guide) > 1) continue;
        const vectors = [a, b].map(({ mask }) => {
          const far = mask.filter((p) => !shared.some((q) => dist(p, q) < 0.003));
          return far.length === 2
            ? { x: (far[0].x + far[1].x) / 2 - v.x, y: (far[0].y + far[1].y) / 2 - v.y }
            : undefined;
        });
        const [x, y] = vectors;
        if (
          !x ||
          !y ||
          Math.abs(x.x * y.x + x.y * y.y) > 0.001 * Math.hypot(x.x, x.y) * Math.hypot(y.x, y.y)
        )
          continue;
        if (
          ![a, b].every((arm, k) => {
            const d = vectors[k]!,
              axis = Math.abs(d.x) > Math.abs(d.y) ? 0 : 1;
            const u = axes[axis],
              w = axes[1 - axis];
            if (
              arm.group.length !== page.tiles.find((t) => t.size === label)?.slots.length ||
              Math.abs(d[w]) > 0.003 ||
              Math.abs(d[u]) <= 0.003
            )
              return false;
            const match = matchSizeMotif(arm.group, page, label, axis, 1, budget);
            if (!match) return false;
            const owners = runs.filter(
              (row) =>
                row.axis === axis &&
                row.marks.every((m) => (m.c[u] - v[u]) * d[u] > 0) &&
                row.transverse.every(
                  (position, j) => Math.abs(position - match.transverse[j]) < 0.01,
                ),
            );
            return (
              owners.length === 1 &&
              visibleArm(
                match.ordered,
                match.fit,
                arm.localMask,
                arm.box,
                v,
                shared,
                d,
                page.sheet,
                budget,
              )
            );
          })
        )
          continue;
        const cross = (p: PtMm) =>
          (shared[1].x - shared[0].x) * (p.y - shared[0].y) -
          (shared[1].y - shared[0].y) * (p.x - shared[0].x);
        const side = (mask: PtMm[]) =>
          mask.filter((p) => shared.every((q) => dist(p, q) >= 0.003)).map(cross);
        const left = side(a.mask),
          right = side(b.mask);
        if (!left.every((z) => z * left[0] > 0) || !right.every((z) => z * left[0] < 0)) continue;
        // A long or malformed alternative is still an alternative. Inspect the
        // original paint block, including operations the glyph reader dropped.
        const armsBounds = [bboxOf(a.mask), bboxOf(b.mask)];
        budget.spend(page.paths.length, 'competing corner paint');
        if (
          page.paths.some((path) => {
            if (path.src.op <= last || path.src.op >= next) return false;
            const clip = page.styles[path.style].clip;
            if (clip === a.clip || clip === b.clip) return false;
            const masks = clip ? page.clips?.[clip]?.masks : undefined;
            if (!path.unknownPaint && !path.unknownFill && path.visibleFill?.length === 0)
              return false;
            const polygons = masks?.length ? masks : [path.visibleFill ?? path.pts];
            return polygons.some((poly) => {
              const b = bboxOf(poly.map(page.sheet));
              return armsBounds.some(
                (arm) =>
                  b.maxX >= arm.minX &&
                  b.minX <= arm.maxX &&
                  b.maxY >= arm.minY &&
                  b.minY <= arm.maxY,
              );
            });
          })
        )
          continue;
        hits.push(v);
      }
  }
  return hits.length === 1 ? hits[0] : undefined;
}
// A separately drawn notch stays a feature. If the guide itself follows a
// printed notch edge, replacing that edge with a straight side would erase it.
function followsNotch(guide: PtMm[], ring: PtMm[], pages: Evidence[], budget: WorkBudget) {
  const tips = guide.flatMap((p, i) => {
    const d = Math.min(...ring.map((a, j) => segNearest(p, a, ring[(j + 1) % 4]).d));
    return d > 0.05
      ? [{ p, near: [guide[(i + guide.length - 1) % guide.length], guide[(i + 1) % guide.length]] }]
      : [];
  });
  if (!tips.length) return false;
  return pages.some((page) =>
    page.paths.some((path) => {
      if (path.background || path.unknownPaint || path.pts.length < 2) return false;
      const style = page.styles[path.style];
      if (
        !style.strokeRgb ||
        style.fill ||
        style.dash?.length ||
        (style.clip && page.clips?.[style.clip]?.masks?.length !== 0)
      )
        return false;
      const pts = path.pts.map(page.sheet);
      budget.spend(tips.length * pts.length, 'source notch edges');
      return tips.some(({ p, near }) =>
        pts.some((q, i) => {
          if (dist(p, q) > 0.01) return false;
          const adjacent = [pts[i - 1], pts[i + 1]].filter(Boolean);
          return adjacent.some(
            (z) =>
              dist(z, q) > 0.05 &&
              near.some((g) => {
                const length = dist(p, g);
                if (length <= 0.05) return false;
                const t = Math.min(0.1, length, dist(z, q)) / length;
                const sample = { x: p.x + t * (g.x - p.x), y: p.y + t * (g.y - p.y) };
                return (
                  segNearest(sample, q, z).d < 0.005 &&
                  ring.some((a, j) => segNearest(z, a, ring[(j + 1) % 4]).d < 0.01)
                );
              }),
          );
        }),
      );
    }),
  );
}
const identity: Frame = (p) => p;
function rectangleBounds(ring: PtMm[]) {
  const b = bboxOf(ring),
    { minX: l, minY: d, maxX: r, maxY: t } = b;
  if (
    Math.min(r - l, t - d) >= 4 &&
    ring.every((p, i) => {
      const q = ring[(i + 1) % ring.length],
        x = (p.x + q.x) / 2,
        y = (p.y + q.y) / 2;
      return (
        Math.min(p.x - l, r - p.x, p.y - d, t - p.y) <= 1 &&
        Math.min(x - l, r - x, y - d, t - y) <= 1
      );
    })
  )
    return b;
}
export function symbolicRectangle(outer: PtMm[], pages: GuardPage[], label: string, file?: string) {
  if (outer.length < 4 || (!file && new Set(pages.map((p) => p.pose.file)).size !== 1)) return;
  let project: Frame = identity,
    unproject: Frame = identity;
  let bounds = rectangleBounds(outer);
  if (!bounds) {
    let length = 0,
      dx = 0,
      dy = 0;
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i],
        q = outer[(i + 1) % outer.length],
        span = dist(p, q);
      if (span > length) {
        length = span;
        dx = (q.x - p.x) / span;
        dy = (q.y - p.y) / span;
      }
    }
    project = (p) => ({ x: p.x * dx + p.y * dy, y: p.y * dx - p.x * dy });
    unproject = (p) => ({ x: p.x * dx - p.y * dy, y: p.y * dx + p.x * dy });
    outer = outer.map(project);
    bounds = rectangleBounds(outer);
    if (!bounds) return;
  }
  const { minX: l, minY: d, maxX: r, maxY: t } = bounds;
  const budget = new WorkBudget();
  const evidence = pages.flatMap((p) => {
    if ((file && p.pose.file !== file) || !p.symbolic?.tiles.some((tile) => tile.size === label))
      return [];
    const sheet = (q: PtMm) => project(apply(p.pose.toSheet, q.x, q.y));
    const frame = tileCorners(p, sheet),
      bb = bboxOf(frame);
    if (bb.maxX < l || bb.maxY < d || bb.minX > r || bb.minY > t) return [];
    budget.spend(p.symbolic.page.paths.length, 'symbolic rectangle source paths');
    if (project !== identity) return [read(p, sheet, frame)];
    let item = cache.get(p);
    if (!item) {
      item = read(p, sheet, frame);
      cache.set(p, item);
    }
    return [item];
  });
  if (!evidence.length) return;
  // Locate the actual axes from the adjacent mask diagonals. The fill may follow
  // the edge of a printed mark, so its bounding box only locates the search.
  const guides = [
    { x: l, y: d },
    { x: r, y: d },
    { x: r, y: t },
    { x: l, y: t },
  ];
  const probes = guides.map((g) =>
    evidence
      .flatMap((page) => page.arms.filter((a) => a.mask.some((p) => dist(p, g) < 3)))
      .flatMap((a) =>
        a.mask.flatMap((p, i) => {
          const q = a.mask[(i + 1) % 4];
          if (Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01) return [];
          const v = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
          return dist(v, g) <= 1 ? [v] : [];
        }),
      ),
  );
  const centers = probes.map((v) => v[0]);
  if (centers.some((v, i) => !v || probes[i].some((p) => dist(p, v) > 0.003))) return;
  const runs = centers.map((p, i) => {
    const q = centers[(i + 1) % 4],
      axis = (i % 2) as 0 | 1,
      u = axes[axis],
      v = axes[1 - axis];
    if (Math.abs(p[v] - q[v]) > 0.003) return;
    return sides(
      evidence,
      axis,
      Math.min(p[u], q[u]),
      Math.max(p[u], q[u]),
      (p[v] + q[v]) / 2,
      label,
      budget,
    );
  });
  if (!runs.every((s): s is Series[] => !!s)) return;
  const vertices = centers.map((p) => corner(p, evidence, label, budget, runs));
  if (
    vertices.every((p): p is PtMm => !!p) &&
    !followsNotch(outer, vertices, evidence, budget) &&
    outer.every(
      (p, i) =>
        dist(p, outer[(i + 1) % outer.length]) === 0 ||
        followsGuide(p, outer[(i + 1) % outer.length], vertices, budget),
    )
  )
    return vertices.map(unproject);
}
