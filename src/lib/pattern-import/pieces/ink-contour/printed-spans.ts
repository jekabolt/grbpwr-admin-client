import { srcKey } from '../../clean';
import { WorkBudget } from '../../adapters/budget';
import { apply } from '../../adapters/raster/affine';
import type { BoxMm, PtMm, IRPath } from '../../types';
import { bboxOf, dist, segNearest } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';
import { polygonPen } from '../guard/legend-pen';
import { arcLengths, pointAt, subPolyline, dot, sub, unit } from '../grade/vec';
import { PointIndex } from './graph';
import { inBox } from './own-perimeter';
import { visibleEdges } from '../source-visibility';

type End = PtMm & { dir: PtMm; path: number };
export type PrintedSpan = {
  points: PtMm[];
  ops: number[];
  page: number;
  sources?: IRPath['src'][];
  anchors?: [IRPath['src'], IRPath['src']];
  axis?: () => PtMm[];
  /** Fully visible pen paths, each directed from this turn to the opposite end. */
  sides?: () => [PtMm[], PtMm[]] | undefined;
};
const penTurns = new WeakMap<GuardPage, Map<string, PrintedSpan[]>>();

// Numerical identity in millimetres, independent of the perimeter coverage radius.
const axisEpsilon = 1e-7;
export function sameAxis(a: PtMm[], b: PtMm[]) {
  if (
    !a.length ||
    !b.length ||
    dist(a[0], b[0]) > axisEpsilon ||
    dist(a.at(-1)!, b.at(-1)!) > axisEpsilon
  )
    return false;
  const x = arcLengths(a),
    y = arcLengths(b);
  if (Math.abs(x.at(-1)! - y.at(-1)!) > axisEpsilon) return false;
  // Between successive vertices on either path, the displacement at equal
  // arc length is affine. Checking every breakpoint also preserves notches.
  return (
    a.every((p, i) => dist(p, pointAt(b, y, x[i])) <= axisEpsilon) &&
    b.every((p, i) => dist(p, pointAt(a, x, y[i])) <= axisEpsilon)
  );
}

// A numbered pen may end in an incomplete dash period, followed by a solid
// corner and another partial period before its full identifying pen resumes.
export function nativeSpans(page: GuardPage) {
  const cached = penTurns.get(page);
  if (cached) return cached;
  const result = new Map<string, PrintedSpan[]>();
  const paint = page.polygonPaint,
    keys = page.printedDashes;
  if (!paint || !keys?.length) return result;
  const budget = new WorkBudget();
  const owners = page.styles.map((s) => polygonPen(s, keys));
  const sources = new Map(page.strokes.map((s) => [srcKey(s.src), s]));
  const frame = { minX: 0, minY: 0, maxX: page.pose.widthMm, maxY: page.pose.heightMm };
  const ends = new PointIndex<End>(2);
  const rows = paint.paths.map((p, i) => {
    const s = page.styles[p.style],
      pts = p.pts;
    if (p.closed || p.background || p.unknownPaint || !s?.strokeRgb || s.fill || pts.length < 2)
      return;
    const clip = s.clip ? paint.clips?.[s.clip] : undefined;
    if (s.clip && clip?.masks?.length !== 0) return;
    const visible = (v: PtMm) => inBox(v, frame) && (!clip || inBox(v, clip.box));
    const end = (a: PtMm, b: PtMm) => {
      const e = { ...a, dir: unit(sub(a, b)), path: i };
      if (visible(a) && dist(a, b) > 0) ends.add(e);
      return e;
    };
    const curves = sources.get(srcKey(p.src))?.curves;
    const first = curves?.find((c) => c.from === 0),
      last = curves?.find((c) => c.to === pts.length - 1);
    const outgoing = [first?.c1, first?.c2, pts[1]].find(
      (q) => q && dist(q, pts[0]) > axisEpsilon,
    )!;
    const incoming = [last?.c2, last?.c1, pts.at(-2)].find(
      (q) => q && dist(q, pts.at(-1)!) > axisEpsilon,
    )!;
    if (!outgoing || !incoming) return;
    return {
      p,
      s,
      pts,
      owner: owners[p.style],
      box: clip
        ? {
            minX: Math.max(0, clip.box.minX),
            minY: Math.max(0, clip.box.minY),
            maxX: Math.min(frame.maxX, clip.box.maxX),
            maxY: Math.min(frame.maxY, clip.box.maxY),
          }
        : frame,
      visible,
      start: end(pts[0], outgoing),
      end: end(pts.at(-1)!, incoming),
    };
  });
  const cosine = Math.cos((5 * Math.PI) / 180);
  type Row = NonNullable<(typeof rows)[number]>;
  const lerp = (a: PtMm, b: PtMm) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  function sampled(row: Row, precision: number) {
    const source = sources.get(srcKey(row.p.src));
    if (!source || (!source.curves?.length && !paint!.straight.has(row.p.id))) return;
    const points = [row.pts[0]];
    function cubic(a: PtMm, b: PtMm, c: PtMm, d: PtMm) {
      budget.spend(1, 'curved pen subdivisions');
      if (
        Math.max(segNearest(b, a, d).d, segNearest(c, a, d).d) <= precision &&
        dot(sub(b, a), sub(d, a)) >= 0 &&
        dot(sub(d, c), sub(d, a)) >= 0 &&
        dot(sub(c, b), sub(d, a)) >= 0
      ) {
        points.push(d);
        return;
      }
      const u = lerp(a, b),
        v = lerp(b, c),
        w = lerp(c, d),
        x = lerp(u, v),
        y = lerp(v, w),
        m = lerp(x, y);
      cubic(a, u, x, m);
      cubic(m, y, w, d);
    }
    let i = 0;
    for (const c of source.curves ?? []) {
      while (i < c.from) points.push(row.pts[++i]);
      cubic(row.pts[c.from], c.c1, c.c2, row.pts[c.to]);
      i = c.to;
    }
    while (i + 1 < row.pts.length) points.push(row.pts[++i]);
    return points;
  }
  const samples = new Map<Row, PtMm[] | undefined>();
  const exactSamples = new Map<Row, PtMm[] | undefined>();
  function geometry(row: Row, exact = false) {
    const cache = exact ? exactSamples : samples;
    if (!cache.has(row)) cache.set(row, sampled(row, exact ? axisEpsilon / 16 : 0.001));
    return cache.get(row);
  }
  type Route = {
    sources: IRPath['src'][];
    points: PtMm[];
    ops: number[];
    anchor: End;
    turn: boolean;
    axis: () => PtMm[];
  };
  const penGaps = (row: Row) => row.s.dash!.flatMap((g, i) => (i % 2 ? [g, g / 2] : []));
  const possibleGaps = new Map<string, Set<number>>();
  for (const row of rows)
    if (row?.owner) {
      const set = possibleGaps.get(row.owner) ?? new Set();
      for (const g of penGaps(row)) set.add(g);
      possibleGaps.set(row.owner, set);
    }
  // The short tip is enough for splicing. Distinct full-size strokes may
  // coincide for longer than that tip before they leave in different directions.
  // Compare their complete visible exits, following exact split operations.
  function anchorAxis(entry: End, seen: Set<number>): PtMm[] | undefined {
    if (seen.has(entry.path) || seen.size > 64) return;
    const row = rows[entry.path]!,
      geom = geometry(row, true);
    if (!geom || !row.visible(entry)) return;
    const pts = entry === row.start ? geom : geom.slice().reverse();
    const visible = visibleEdges(pts, row.box, false);
    if (visible !== true) {
      if (!visible || visible.length !== 1 || visible[0][0] !== 0) return;
      const hi = visible[0][1],
        i = Math.floor(hi),
        a = pts[i],
        b = pts[i + 1] ?? a;
      return [
        ...pts.slice(0, i + 1),
        { x: a.x + (hi - i) * (b.x - a.x), y: a.y + (hi - i) * (b.y - a.y) },
      ];
    }
    const exit = entry === row.start ? row.end : row.start;
    const next = ends
      .near(exit, axisEpsilon)
      .filter(
        (e) =>
          e.path !== entry.path &&
          rows[e.path]?.owner === row.owner &&
          dot(e.dir, exit.dir) < 1 - 1e-8,
      );
    if (!next.length) return pts;
    let suffix: PtMm[] | undefined;
    seen.add(entry.path);
    for (const e of next) {
      budget.spend(1, 'coincident pen exits');
      const more = anchorAxis(e, seen);
      if (!more || (suffix && !sameAxis(suffix, more))) return;
      suffix = more;
    }
    seen.delete(entry.path);
    return [...pts, ...suffix!];
  }
  function walk(start: End, owner: string): Route | undefined {
    const source = rows[start.path]!;
    const gaps = [...possibleGaps.get(owner)!];
    const reach = gaps.reduce((m, g) => Math.max(m, g), 0) + 0.05;
    if (!gaps.length || reach > 10) return;
    const links: number[] = [];
    const visited = new Set([start.path]);
    let solution: Route | undefined,
      uncertain = false;
    const tip = (row: Row, end: End, arriving: boolean, exact = false) => {
      const all = geometry(row, exact);
      if (!all) return;
      let pts = end === row.start ? all : all.slice().reverse();
      if (arcLengths(pts).at(-1)! < 3) {
        const joined = anchorAxis(end, new Set());
        if (!joined) return;
        pts = joined;
      }
      const cut = subPolyline(pts, arcLengths(pts), 0, 3);
      if (cut.length >= 2 && cut.every(row.visible)) return arriving ? cut.reverse() : cut;
    };
    const steps: End[] = [];
    const head = tip(source, start, true);
    if (!head) return;
    function trace(exit: End, points: PtMm[], ops: number[], turn: boolean) {
      if (uncertain) return;
      if (ops.length > 64) {
        uncertain = true;
        return;
      }
      let choices = 0;
      for (const entry of ends.near(exit, reach)) {
        if (visited.has(entry.path)) continue;
        const row = rows[entry.path]!;
        if (
          (row.owner && row.owner !== owner) ||
          Math.abs(source.s.widthMm - row.s.widthMm) >= 0.02 ||
          String(source.s.strokeRgb) !== String(row.s.strokeRgb)
        )
          continue;
        const gap = dist(exit, entry),
          dir = unit(sub(entry, exit));
        if (gap <= axisEpsilon) {
          // A split may be placed at a corner. An overlapping return along
          // the stroke just traversed is not a continuation.
          if (dot(exit.dir, entry.dir) > 1 - 1e-8) continue;
        } else if (
          !gaps.some((g) => Math.abs(g - gap) <= 0.05) ||
          dot(exit.dir, dir) < cosine ||
          dot(entry.dir, dir) > -cosine
        )
          continue;
        budget.spend(1, 'printed route alternatives');

        const pathOps = [...ops, row.p.src.op];
        if (row.owner) {
          const allowed = [...penGaps(source), ...penGaps(row)];
          if (
            ![...links, gap].every(
              (d) => d <= axisEpsilon || allowed.some((g) => Math.abs(g - d) <= 0.05),
            )
          )
            continue;
          choices++;
          const tail = tip(row, entry, false);
          if (!tail) {
            uncertain = true;
            return;
          }
          const arc = [...points, ...tail];
          const pathSteps = steps.slice();
          const axis = () => [
            ...(tip(source, start, true, true) ?? []),
            ...pathSteps.flatMap((e) => {
              const via = rows[e.path]!,
                pts = geometry(via, true)!;
              return via.start === e ? pts : pts.slice().reverse();
            }),
            ...(tip(row, entry, false, true) ?? []),
          ];
          if (
            solution &&
            (dist(solution.anchor, entry) > axisEpsilon || !sameAxis(solution.axis(), axis()))
          ) {
            uncertain = true;
            return;
          }
          if (solution && solution.anchor !== entry) {
            const a = anchorAxis(solution.anchor, new Set()),
              b = anchorAxis(entry, new Set());
            if (!a || !b || !sameAxis(a, b)) {
              uncertain = true;
              return;
            }
          }
          solution ??= {
            points: arc,
            ops: pathOps,
            anchor: entry,
            turn,
            axis,
            sources: [source.p.src, ...pathSteps.map((e) => rows[e.path]!.p.src), row.p.src],
          };
          continue;
        }
        choices++;
        const geom = geometry(row);
        if (!geom || !geom.every(row.visible)) {
          uncertain = true;
          return;
        }
        const forward = entry === row.start;
        const leg = forward ? geom : geom.slice().reverse();
        visited.add(entry.path);
        links.push(gap);
        steps.push(entry);
        trace(
          forward ? row.end : row.start,
          [...points, ...leg],
          pathOps,
          turn ||
            (!row.s.dash?.length && leg.length >= 3) ||
            (gap <= axisEpsilon && dot(exit.dir, entry.dir) > -cosine),
        );
        steps.pop();
        links.pop();
        visited.delete(entry.path);
      }
      if (!choices) uncertain = true;
    }
    trace(start, head, [source.p.src.op], false);
    return uncertain ? undefined : solution;
  }
  const resolved = new Set<End>();
  for (const row of rows) {
    if (!row?.owner) continue;
    for (const start of [row.start, row.end]) {
      if (resolved.has(start) || !row.visible(start)) continue;
      const forward = walk(start, row.owner);
      if (!forward?.turn || forward.ops.length < 3) continue;
      const back = walk(forward.anchor, row.owner);
      if (
        !back ||
        (!sameAxis(forward.points, back.points.slice().reverse()) &&
          !sameAxis(forward.axis(), back.axis().reverse()))
      )
        continue;
      resolved.add(start);
      resolved.add(forward.anchor);
      const spans = result.get(row.owner) ?? [];
      const points = forward.points.map((q) => apply(page.pose.toSheet, q.x, q.y));
      const axis = () => forward.axis().map((q) => apply(page.pose.toSheet, q.x, q.y));
      if (
        spans.some((s) => {
          for (const reverse of [false, true]) {
            if (
              dist(s.points[0], points[reverse ? points.length - 1 : 0]) > axisEpsilon ||
              dist(s.points.at(-1)!, points[reverse ? 0 : points.length - 1]) > axisEpsilon
            )
              continue;
            if (sameAxis(s.axis!(), reverse ? axis().reverse() : axis())) return true;
          }
          return false;
        })
      )
        continue;
      spans.push({
        points,
        axis,
        ops: forward.ops,
        sources: forward.sources,
        anchors: [row.p.src, rows[forward.anchor.path]!.p.src],
        sides: () => {
          const sides: PtMm[][] = [];
          for (const end of [start, forward.anchor]) {
            const side = rows[end.path]!;
            const source = sources.get(srcKey(side.p.src));
            if (
              !source?.clip ||
              source.masks?.length ||
              !side.pts.every(side.visible) ||
              source.curves?.some((c) => !side.visible(c.c1) || !side.visible(c.c2))
            )
              return;
            const sourcePoints = geometry(side);
            if (!sourcePoints || visibleEdges(sourcePoints, source.clip, false) !== true) return;
            const line = sourcePoints.map((p) => apply(page.pose.toSheet, p.x, p.y));
            sides.push(end === side.start ? line : line.reverse());
          }
          return [sides[0], sides[1]];
        },
        page: page.pose.page,
      });
      result.set(row.owner, spans);
    }
  }
  penTurns.set(page, result);
  return result;
}

export function regionSpans(pages: GuardPage[], region: BoxMm, size: string) {
  return pages.flatMap((page) => {
    const { widthMm: w, heightMm: h, toSheet: t } = page.pose;
    const b = bboxOf([apply(t, 0, 0), apply(t, w, 0), apply(t, 0, h), apply(t, w, h)]);
    if (
      b.maxX < region.minX ||
      b.minX > region.maxX ||
      b.maxY < region.minY ||
      b.minY > region.maxY
    )
      return [];
    return nativeSpans(page).get(size) ?? [];
  });
}

// Both anchors must project onto a single local arc of the original guide.
// Apply every disjoint correction against that same guide, including across
// the closing edge. A competing overlapping interval invalidates both.
export function splicePrintedSpans(ring: PtMm[], spans: PrintedSpan[], snap: number) {
  const budget = new WorkBudget();
  const nearest = (p: PtMm) => {
    let at = 0,
      best = Infinity;
    const hits: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      budget.spend(1, 'printed span projection');
      const { d, u } = segNearest(p, ring[i], ring[(i + 1) % ring.length]);
      if (d < best) {
        best = d;
        at = (i + u) % ring.length;
      }
      if (d <= snap) hits.push(i);
    }
    const gaps = hits.filter(
      (v, k) => (hits[(k + 1) % hits.length] - v + ring.length) % ring.length > 1,
    );
    return best <= snap && gaps.length <= 1 ? at : undefined;
  };
  const n = ring.length,
    mod = (x: number) => ((x % n) + n) % n;
  const accepted: { a: number; b: number; span: PrintedSpan }[] = [];
  for (const s of spans) {
    let pts = s.points,
      a = nearest(pts[0]),
      b = nearest(pts.at(-1)!);
    if (a === undefined || b === undefined || a === b) continue;
    const segments = (a: number, b: number) =>
      Array.from(
        { length: Math.max(0, Math.ceil(a + mod(b - a)) - Math.floor(a) - 1) },
        (_, k) => ring[(Math.floor(a) + 1 + k) % n],
      );
    const length = (points: PtMm[]) =>
      points.slice(1).reduce((sum, p, i) => sum + dist(p, points[i]), 0);
    if (length([pts[0], ...segments(a, b), pts.at(-1)!]) > length(pts) + 2 * snap) {
      [a, b] = [b, a];
      pts = pts.slice().reverse();
    }
    const original = [pts[0], ...segments(a, b), pts.at(-1)!];
    if (Math.abs(length(original) - length(pts)) > 2 * snap) continue;
    const axis = () => {
      const precise = s.axis?.() ?? s.points;
      return pts === s.points ? precise : precise.slice().reverse();
    };
    if (
      accepted.some(
        (v) =>
          dist(v.span.points[0], pts[0]) <= axisEpsilon &&
          sameAxis(v.span.axis?.() ?? v.span.points, axis()),
      )
    )
      continue;
    accepted.push({ a, b, span: { ...s, points: pts, axis } });
  }
  const clean = accepted.filter(
    (v, i) =>
      !accepted.some(
        (w, j) => i !== j && (mod(v.a - w.a) < mod(w.b - w.a) || mod(w.a - v.a) < mod(v.b - v.a)),
      ),
  );
  if (!clean.length) return { points: ring, spans: [] };
  const base = clean[0].a;
  clean.sort((v, w) => mod(v.a - base) - mod(w.a - base));
  const pts: PtMm[] = [];
  for (const [i, v] of clean.entries()) {
    pts.push(...v.span.points);
    const end = base + mod(v.a - base) + mod(v.b - v.a);
    const next = base + (i + 1 < clean.length ? mod(clean[i + 1].a - base) : n);
    for (let k = Math.floor(end) + 1; k < next; k++) pts.push(ring[k % n]);
  }
  return {
    points: pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length]) > 1e-8),
    spans: clean.map((v) => v.span),
  };
}
