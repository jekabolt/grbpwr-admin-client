import { tableRanges, type RangeEvidence } from './table-ranges';
import { nativeSpans } from '../ink-contour/printed-spans';
import { matches, period, polygonPen, type Match } from './legend-pen';
export { polygonPen } from './legend-pen';
import { readGlyphInk, type NamedGlyph } from '../../sizes/glyph-ink';
import { readPrintedLegend, type PrintedDash } from '../../sizes/printed-dash';
import { WorkBudget } from '../../adapters/budget';
import { srcKey } from '../../clean';
import { boxOfPts } from '../../adapters/pdf/geom';
import type {
  ChainSet,
  GuardSource,
  IRPage,
  IRPath,
  PagePose,
  PtMm,
  Sheet,
  SizeRun,
  SourceDoc,
  Style,
} from '../../types';
import { visibleEdges } from '../source-visibility';
import { dist, pointInPoly, segNearest } from '../geom';

type Stroke = Pick<IRPath, 'pts' | 'closed' | 'src' | 'style' | 'background'> &
  Pick<GuardSource, 'clip' | 'curves'> & { masks?: PtMm[][] };
export type GuardPage = {
  tableRanges?: RangeEvidence[];
  symbolic?: { page: IRPage; tiles: import('../../sizes/printed-glyph').Tile[] };
  pose: PagePose;
  styles: Style[];
  strokes: Stroke[];
  printedDashes?: PrintedDash[];
  /** Original paint order, including operations that interrupt a perimeter. */
  polygonPaint?: { paths: IRPath[]; clips?: IRPage['glyphClips']; straight: ReadonlySet<number> };
  glyphs?: NamedGlyph[];
  glyphClips?: IRPage['glyphClips'];
};

export function collectGuardPages(
  docs: SourceDoc[],
  sheet: Pick<Sheet, 'poses'>,
  /** Stage 3: the pens the operator showed («the line of size N»), as legend keys of every file. */
  operatorPens: readonly PrintedDash[] = [],
): GuardPage[] {
  const pages: GuardPage[] = [];
  const files = new Set(sheet.poses.map((p) => p.file));
  const pens = new Map(
    docs
      .filter((d) => files.has(d.file.id))
      .map((d) => [d.file.id, withOperatorPens(readPrintedLegend(d.pages), operatorPens)]),
  );
  for (const pose of sheet.poses) {
    const page = docs.find((d) => d.file.id === pose.file)?.pages.find((p) => p.page === pose.page);
    if (!page?.guardSources) continue;
    const strokes: Stroke[] = [];
    for (const source of page.guardSources) {
      const path = page.paths[source.path];
      if (path)
        strokes.push({
          pts: path.pts,
          closed: path.closed,
          src: path.src,
          style: path.style,
          background: path.background,
          clip: source.clip,
          curves: source.curves,
          masks: page.glyphClips?.[page.styles[path.style].clip ?? '']?.masks ?? undefined,
        });
    }
    const legend = pens.get(pose.file);
    let polygonPaint: GuardPage['polygonPaint'];
    if (legend?.dashes.length) {
      const straight = new Set<number>();
      for (const source of page.guardSources) {
        const path = page.paths[source.path];
        if (path && !source.curves?.length && !page.glyphCurves?.[path.id]?.length)
          straight.add(path.id);
      }
      polygonPaint = { paths: page.paths, clips: page.glyphClips, straight };
    }
    const guard: GuardPage = {
      pose,
      styles: page.styles,
      strokes,
      printedDashes: legend?.dashes,
      symbolic: legend?.tiles.length ? { page, tiles: legend.tiles } : undefined,
      polygonPaint,
      glyphClips: page.glyphClips,
      glyphs: legend?.tiles.length ? readGlyphInk(page, legend.tiles) : undefined,
    };
    if (legend && 'swatches' in legend && legend.swatches) {
      // Recognize against the full table first. Removing one sample cannot disambiguate its twin.
      guard.tableRanges = tableRanges(guard, legend.swatches).filter(
        (range) => !operatorPens.some((pen) => pen.size === range.size),
      );
    }
    pages.push(guard);
  }
  return pages;
}

type Key = PrintedDash;
function samePen(a: Key, b: Key) {
  return (
    a.dash.length === b.dash.length &&
    Math.abs(a.width - b.width) < 0.02 &&
    a.dash.every((v, i) => Math.abs(v - b.dash[i]) < 0.03)
  );
}

// The PDF adapter's fill tolerance may represent a long shallow curve with one chord.
// Recover the original cubic for this measurement without changing the piece geometry.
function strokePoints(s: Stroke, budget: WorkBudget, precision?: number) {
  if (!s.curves?.length) return s.pts;
  const pts: PtMm[] = [s.pts[0]];
  let i = 0;
  for (const c of s.curves) {
    while (i < c.from) pts.push(s.pts[++i]);
    const a = s.pts[c.from],
      b = s.pts[c.to],
      n = Math.max(8, Math.min(2000, Math.floor(dist(a, c.c1) + dist(c.c1, c.c2) + dist(c.c2, b))));
    // Linear interpolation on each t interval deviates by at most max|B″| / (8n²).
    const curvature = (p: PtMm, q: PtMm, r: PtMm) =>
      Math.hypot(p.x - 2 * q.x + r.x, p.y - 2 * q.y + r.y);
    const count = precision
      ? Math.max(
          n,
          Math.ceil(
            Math.sqrt(
              (0.75 * Math.max(curvature(a, c.c1, c.c2), curvature(c.c1, c.c2, b))) / precision,
            ),
          ),
        )
      : n;
    budget.spend(count, 'PDF curve samples');
    for (let j = 1; j <= count; j++) {
      const t = j / count,
        u = 1 - t;
      pts.push({
        x: u ** 3 * a.x + 3 * u * u * t * c.c1.x + 3 * u * t * t * c.c2.x + t ** 3 * b.x,
        y: u ** 3 * a.y + 3 * u * u * t * c.c1.y + 3 * u * t * t * c.c2.y + t ** 3 * b.y,
      });
    }
    i = c.to;
  }
  while (i + 1 < s.pts.length) pts.push(s.pts[++i]);
  return pts;
}
type End = PtMm & { ux: number; uy: number };
function ends(pts: PtMm[]): End[] {
  const ends: End[] = [];
  for (const reverse of [false, true]) {
    const i = reverse ? pts.length - 1 : 0,
      a = pts[i];
    for (let j = i + (reverse ? -1 : 1); j >= 0 && j < pts.length; j += reverse ? -1 : 1) {
      const b = pts[j],
        len = dist(a, b);
      if (len) {
        ends.push({ ...a, ux: (a.x - b.x) / len, uy: (a.y - b.y) / len });
        break;
      }
    }
  }
  return ends;
}

function visibleMarks(s: Stroke, pts: PtMm[], pose: PagePose, step: number, budget: WorkBudget) {
  const lines: PtMm[][] = [];
  if (!s.clip || s.background) return lines;
  const spans = visibleEdges(pts, s.clip, s.closed);
  if (!spans) return lines;
  const n = pts.length - (s.closed ? 0 : 1),
    t = pose.toSheet;
  for (const [lo, hi] of spans === true ? [[0, n]] : spans) {
    let marks: PtMm[] = [];
    for (let i = Math.floor(lo); i < Math.min(n, Math.ceil(hi)); i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        start = Math.max(0, lo - i),
        end = Math.min(1, hi - i);
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const count = Math.max(
        1,
        Math.floor(((end - start) * Math.hypot(t.a * dx + t.c * dy, t.b * dx + t.d * dy)) / step),
      );
      budget.spend(count + 1, 'visible stroke samples');
      for (let j = 0; j <= count; j++) {
        const f = start + ((end - start) * j) / count,
          x = a.x + f * dx,
          y = a.y + f * dy;
        if (s.masks?.some((poly) => !pointInPoly({ x, y }, poly))) {
          if (marks.length) lines.push(marks);
          marks = [];
          continue;
        }
        marks.push({ x: t.a * x + t.c * y + t.e, y: t.b * x + t.d * y + t.f });
      }
    }
    if (marks.length) lines.push(marks);
  }
  return lines;
}

function matchStyles(page: GuardPage, keys: Key[]) {
  const twins = new Map(keys.map((k) => [k, keys.filter((other) => samePen(k, other))]));
  const styles = new Map<number, Match[]>(),
    votes = new Map<Key, Map<number, number>>();
  for (const s of page.strokes) {
    const dash = page.styles[s.style].dash;
    if (!dash?.length) continue;
    if (!styles.has(s.style)) styles.set(s.style, matches(period(dash), keys));
    const fit = styles.get(s.style)!.find((m) => m.error < 0.06 && m.scale > 0.5 && m.scale < 2);
    if (fit) {
      const bins = votes.get(fit.key) ?? new Map<number, number>(),
        bin = Math.round(Math.log(fit.scale) / 0.08);
      bins.set(bin, (bins.get(bin) ?? 0) + 1);
      votes.set(fit.key, bins);
    }
  }
  const scale = new Map(
    [...votes].map(([key, bins]) => [
      key,
      Math.exp(0.08 * [...bins].sort((a, b) => b[1] - a[1])[0][0]),
    ]),
  );
  const assigned = new Map<number, Key>();
  for (const [style, all] of styles) {
    const candidates = all.filter(
      (m) => Math.abs(Math.log(m.scale / (scale.get(m.key) ?? NaN))) < 0.13,
    );
    let best: Match | undefined = candidates[0];
    if (
      !best ||
      best.error >= 0.06 ||
      (candidates[1] &&
        candidates[1].error - best.error <= 0.015 &&
        !samePen(best.key, candidates[1].key))
    )
      best = all.find(
        (m) =>
          (twins.get(m.key)?.length ?? 0) > 1 && m.error < 0.06 && m.scale > 0.75 && m.scale < 1.35,
      );
    if (best) assigned.set(style, best.key);
  }
  // A scaled dash may miss the page-wide scale vote. Recover its individual
  // source only when a reversible printed turn connects it to an independently
  // assigned stroke with the same unique legend pattern.
  const recovered = new Map<Stroke, Key>();
  if (
    page.polygonPaint &&
    [...styles.keys()].some(
      (id) => !assigned.has(id) && polygonPen(page.styles[id], page.printedDashes ?? []),
    )
  ) {
    const bySource = new Map(page.strokes.map((s) => [srcKey(s.src), s]));
    try {
      for (const [label, spans] of nativeSpans(page)) {
        const key = keys.find((k) => k.size === label);
        if (!key || twins.get(key)?.length !== 1) continue;
        for (const span of spans) {
          if (!span.anchors) continue;
          const [a, b] = span.anchors.map((src) => bySource.get(srcKey(src)));
          if (!a || !b || !a.clip || !b.clip || a.background || b.background) continue;
          if (!assigned.has(a.style) && assigned.get(b.style) === key) recovered.set(a, key);
          if (!assigned.has(b.style) && assigned.get(a.style) === key) recovered.set(b, key);
        }
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
      recovered.clear();
    }
  }
  return { twins, keyFor: (stroke: Stroke) => assigned.get(stroke.style) ?? recovered.get(stroke) };
}

const nativeAxes = new WeakMap<GuardPage, Map<string, PtMm[][]>>();

/** Visible centre lines directly assigned to one legend pen on this page. */
export function visibleSizeAxes(
  page: GuardPage,
  label: string,
  budget: WorkBudget,
  unmaskedOnly = false,
) {
  const keys = page.printedDashes;
  if (!keys?.some((k) => k.size === label)) return [];
  let cache = nativeAxes.get(page);
  if (!cache) nativeAxes.set(page, (cache = new Map()));
  const cacheKey = JSON.stringify([label, unmaskedOnly]);
  const saved = cache.get(cacheKey);
  if (saved) return saved;
  const lines: PtMm[][] = [];
  const { twins, keyFor } = matchStyles(page, keys);
  for (const stroke of page.strokes) {
    const key = keyFor(stroke);
    if (
      !key ||
      key.size !== label ||
      (unmaskedOnly && !!stroke.masks?.length) ||
      twins.get(key)?.length !== 1 ||
      !stroke.clip ||
      stroke.background
    )
      continue;
    const t = page.pose.toSheet;
    const precision = unmaskedOnly ? 0.0001 / Math.hypot(t.a, t.b, t.c, t.d) : undefined;
    const spans = visibleMarks(
      stroke,
      strokePoints(stroke, budget, precision),
      page.pose,
      1,
      budget,
    );
    // Clipping can leave the beginning and end of the same closed PDF subpath
    // in separate spans. Its original seam is consecutive in drawing order.
    if (unmaskedOnly && stroke.closed && spans.length > 1) {
      const first = spans[0],
        last = spans[spans.length - 1];
      const start = stroke.pts[0],
        t = page.pose.toSheet;
      const seam = {
        x: t.a * start.x + t.c * start.y + t.e,
        y: t.b * start.x + t.d * start.y + t.f,
      };
      if (dist(first[0], seam) < 1e-8 && dist(last[last.length - 1], seam) < 1e-8) {
        spans[0] = last.concat(first.slice(1));
        spans.pop();
      }
    }
    for (const span of spans) if (span.length >= 2) lines.push(span);
  }
  cache.set(cacheKey, lines);
  return lines;
}

/** Paint-order neighbours on both sides must continue the same unique legend pen.
 * A short residual dash fragment can intervene before the full pen resumes. */
export function nativeRetraceCorners(page: GuardPage, label: string, near: PtMm, reach: number) {
  const keys = page.printedDashes;
  if (!keys?.some((k) => k.size === label)) return [];
  const { twins, keyFor } = matchStyles(page, keys);
  return page.strokes.flatMap((stroke, i) => {
    const pts = stroke.pts;
    if (
      stroke.closed ||
      stroke.background ||
      !stroke.clip ||
      stroke.masks?.length ||
      page.styles[stroke.style].fill ||
      pts.length !== 3 ||
      dist(pts[1], near) > reach ||
      page.styles[stroke.style].dash?.length ||
      visibleEdges(pts, stroke.clip, false) !== true
    )
      return [];
    function follows(step: number, anchor: PtMm) {
      let end = anchor;
      for (let j = 1; j <= 2; j++) {
        const next = page.strokes[i + step * j];
        if (!next?.clip || next.background || next.closed || !page.styles[next.style].dash?.length)
          return false;
        const tip = step < 0 ? next.pts.at(-1)! : next.pts[0];
        const clip = next.clip;
        if (
          tip.x < clip.minX ||
          tip.x > clip.maxX ||
          tip.y < clip.minY ||
          tip.y > clip.maxY ||
          next.masks?.some((poly) => !pointInPoly(tip, poly))
        )
          return false;
        if (dist(end, tip) > reach || segNearest(end, pts[1], tip).d > 0.3) return false;
        const key = keyFor(next);
        if (key) return key.size === label && twins.get(key)?.length === 1;
        end = step < 0 ? next.pts[0] : next.pts.at(-1)!;
      }
      return false;
    }
    return follows(-1, pts[0]) && follows(1, pts[2])
      ? [{ entry: pts[0], vertex: pts[1], exit: pts[2] }]
      : [];
  });
}

/** A chain's ranges refer to assembled paths, which retain the original page/operator/subpath. */
/**
 * The legend with the operator's pens: a pen shown for size N replaces what the legend said of N,
 * and a legend key drawn with the same pen as one shown goes (one pen is one size).
 */
export function withOperatorPens<L extends { dashes: PrintedDash[] }>(
  legend: L,
  operatorPens: readonly PrintedDash[],
): L {
  if (!operatorPens.length) return legend;
  const same = (a: PrintedDash, b: PrintedDash) =>
    Math.abs(a.width - b.width) < 1e-6 &&
    a.dash.length === b.dash.length &&
    a.dash.every((x, i) => Math.abs(x - b.dash[i]) < 1e-6);
  const kept = legend.dashes.filter(
    (d) => !operatorPens.some((p) => p.size === d.size || same(p, d)),
  );
  return { ...legend, dashes: [...kept, ...operatorPens.map((p) => ({ ...p }))] };
}

export function applyPrintedSizes(pages: GuardPage[], sheet: Sheet) {
  const sources = new Map<string, string>();
  for (const page of pages) {
    const keys = page.printedDashes;
    for (const g of page.glyphs ?? [])
      if (g.size)
        sources.set(
          srcKey({ file: page.pose.file, page: page.pose.page, op: g.op, sub: g.sub }),
          g.size,
        );
    if (!keys?.length) continue;
    const { twins, keyFor } = matchStyles(page, keys);
    for (const s of page.strokes) {
      const k = keyFor(s);
      if (k && twins.get(k)?.length === 1 && s.clip && !s.background)
        sources.set(srcKey(s.src), k.size);
    }
  }
  if (!sources.size) return;
  for (const p of sheet.paths) {
    const size = sources.get(srcKey(p.src));
    if (size) p.printedSize = size;
  }
}
function readPage(
  page: GuardPage,
  keys: Key[],
  ink: Map<string, PtMm[][]>,
  budget: WorkBudget,
  uniqueOnly: boolean,
) {
  const { twins, keyFor } = matchStyles(page, keys);
  const endpoints: (End & { key: Key; width: number; gap: number })[] = [];
  function append(key: Key, lines: PtMm[][]) {
    if (uniqueOnly && twins.get(key)?.length !== 1) return;
    for (const twin of twins.get(key) ?? []) {
      const dest = ink.get(twin.size)!;
      for (const line of lines) dest.push(line);
    }
  }
  for (const s of page.strokes) {
    const key = keyFor(s);
    if (!key || s.background) continue;
    const pts = strokePoints(s, budget),
      style = page.styles[s.style];
    append(key, visibleMarks(s, pts, page.pose, 2, budget));
    if (!s.closed) {
      const gap = Math.max(...(style.dash ?? []).filter((_, i) => i % 2));
      for (const e of ends(pts)) endpoints.push({ ...e, key, width: style.widthMm, gap });
    }
  }
  for (const s of page.strokes) {
    const style = page.styles[s.style];
    if (
      style.dash?.length ||
      s.closed ||
      s.background ||
      !s.clip ||
      !style.widthMm ||
      !endpoints.length
    )
      continue;
    const pts = strokePoints(s, budget),
      box = boxOfPts(pts),
      extent = Math.max(box.maxX - box.minX, box.maxY - box.minY);
    if (extent < 0.15 || extent > 30) continue;
    const labels = new Set<Key>();
    for (const e of ends(pts))
      for (const d of endpoints) {
        if (Math.abs(d.width - style.widthMm) > 0.05 * style.widthMm) continue;
        const dx = d.x - e.x,
          dy = d.y - e.y,
          along = dx * e.ux + dy * e.uy;
        if (
          along > -0.2 &&
          along < d.gap + 0.4 &&
          Math.abs(e.ux * dy - e.uy * dx) < 0.25 &&
          e.ux * d.ux + e.uy * d.uy < -0.97 &&
          Math.hypot(dx, dy) < 3.5
        )
          labels.add(d.key);
      }
    if (labels.size === 1) append([...labels][0], visibleMarks(s, pts, page.pose, 1, budget));
  }
}

export function readPdfLayers(
  pages: GuardPage[],
  sheet: Pick<Sheet, 'paths'>,
  set: Pick<ChainSet, 'classes' | 'chains'>,
  run: Pick<SizeRun, 'sizes'>,
  uniqueOnly = false,
  displayFills?: Map<PtMm[], PtMm[]>,
): Map<string, PtMm[][]> {
  const ink = new Map<string, PtMm[][]>();
  if (!pages.length) return ink;
  const keys: Key[] = [];
  const files = new Set(pages.map((p) => p.pose.file));
  if (files.size > 1) {
    for (const file of files) {
      const local = readPdfLayers(
        pages.filter((p) => p.pose.file === file),
        sheet,
        set,
        { sizes: run.sizes.filter((s) => !s.file || s.file === file) },
        uniqueOnly,
        displayFills,
      );
      for (const [size, lines] of local) {
        const bucket = ink.get(size) ?? [];
        for (const line of lines) bucket.push(line);
        ink.set(size, bucket);
      }
    }
    return ink;
  }
  const printed = new Map(pages[0].printedDashes?.map((k) => [k.size, k]));
  const chainById = new Map(set.chains.map((c) => [c.id, c]));
  const pathById = new Map(sheet.paths.map((p) => [p.id, p]));
  for (const size of run.sizes) {
    const direct = printed.get(size.label);
    if (direct) {
      keys.push({ ...direct, dash: period(direct.dash) });
      ink.set(size.label, []);
      continue;
    }
    const cls = set.classes.find((c) => c.id === size.classId && c.role === 'size');
    const sample = cls?.evidence.find((e) => e.kind === 'legend-sample');
    if (sample?.kind !== 'legend-sample') continue;
    const range = chainById.get(sample.chain)?.ranges[0],
      src = range && pathById.get(range.path)?.src;
    if (!src) continue;
    const page = pages.find((p) => p.pose.page === src.page && p.pose.file === src.file);
    const stroke = page?.strokes.find((s) => s.src.op === src.op && s.src.sub === src.sub);
    const style = page && stroke && page.styles[stroke.style];
    if (!style?.dash?.length) continue;
    keys.push({ size: size.label, dash: period(style.dash), width: style.widthMm });
    ink.set(size.label, []);
  }
  if (keys.length) {
    const budget = new WorkBudget();
    try {
      for (const page of pages) readPage(page, keys, ink, budget, uniqueOnly);
    } catch (error) {
      // The guard is advisory. Incomplete evidence must not change an import or a verdict.
      if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
      ink.clear();
    }
  }
  const sizes = new Set(run.sizes.map((s) => s.label));
  for (const page of pages) {
    const t = page.pose.toSheet;
    for (const g of page.glyphs ?? []) {
      if (!sizes.has(g.size)) continue;
      const bucket = ink.get(g.size) ?? [];
      const transform = (p: PtMm) => ({
        x: t.a * p.x + t.c * p.y + t.e,
        y: t.b * p.x + t.d * p.y + t.f,
      });
      const marks = g.marks.map(transform);
      bucket.push(marks);
      if (displayFills && g.filledOutline) displayFills.set(marks, g.filledOutline.map(transform));
      ink.set(g.size, bucket);
    }
  }
  return ink;
}

/**
 * The printed layers a size row keeps after the operator's answers. A layer is read by the row's
 * legend pen (`readPdfLayers` on the proposed set), not by its chains. A renamed row keeps it. A
 * row the operator split or moved (legend edits) drops it: which pen is that row is open again. A
 * row whose chains changed only by per-line answers (LINEFIX, chains/assign.ts) keeps it — one
 * line put into a size is not a new pen. `legend` = the set after the legend edits and before the
 * line answers; `current` = after both.
 */
export function keptPrintedInk(
  run: Pick<SizeRun, 'sizes'>,
  layers: ReadonlyMap<string, PtMm[][]>,
  proposed: Pick<ChainSet, 'classes'>,
  legend: Pick<ChainSet, 'classes'>,
  current: Pick<ChainSet, 'classes'>,
): NonNullable<ChainSet['printedInk']> {
  const now = new Map(current.classes.map((c) => [c.id, c]));
  const edited = new Map(legend.classes.map((c) => [c.id, c]));
  const initial = new Map(proposed.classes.map((c) => [c.id, c]));
  return run.sizes.flatMap((s) => {
    if (s.classId == null) return [];
    const row = now.get(s.classId),
      byLegend = edited.get(s.classId),
      prior = initial.get(s.classId),
      lines = layers.get(s.label);
    return lines?.length &&
      row?.role === 'size' &&
      byLegend &&
      prior &&
      byLegend.chains.length === prior.chains.length &&
      byLegend.chains.every((c, i) => prior.chains[i] === c)
      ? [{ classId: row.id, sourceLabel: s.label, lines }]
      : [];
  });
}

export function readDashInk(...args: Parameters<typeof readPdfLayers>) {
  return new Map([...readPdfLayers(...args)].map(([size, lines]) => [size, lines.flat()]));
}

/** Straight PDF subpaths in drawing order. The size reader's visible ink lines
 * independently confirm every vertex before any such stroke is used. */
export function* solidSourceStrokes(pages: GuardPage[]) {
  const budget = new WorkBudget();
  for (const page of pages) {
    const t = page.pose.toSheet;
    for (const s of page.strokes) {
      if (
        s.closed ||
        s.background ||
        !s.clip ||
        s.curves?.length ||
        page.styles[s.style].dash?.length ||
        s.pts.length < 3
      )
        continue;
      budget.spend(s.pts.length, 'solid PDF source vertices');
      yield s.pts.map((p) => ({ x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f }));
    }
  }
}

/** Full dashed source subpaths, in sheet coordinates. Only visible source strokes
 * participate. Two coincident pens keep both labels for the nesting pass. */
export function contourSources(pages: GuardPage[]) {
  const paths: { sizes: string[]; points: PtMm[]; visibleTurns?: number[] }[] = [],
    unnamed: PtMm[] = [];
  const budget = new WorkBudget();
  try {
    for (const page of pages) {
      const t = page.pose.toSheet;
      const transform = (p: PtMm) => ({
        x: t.a * p.x + t.c * p.y + t.e,
        y: t.b * p.x + t.d * p.y + t.f,
      });
      for (const g of page.glyphs ?? [])
        if (!g.size) for (const p of g.marks) unnamed.push(transform(p));
      const keys = page.printedDashes ?? [];
      if (!keys.length) continue;
      const { twins, keyFor } = matchStyles(page, keys);
      for (const stroke of page.strokes) {
        if (!stroke.clip || stroke.background) continue;
        const key = keyFor(stroke);
        if (!key) continue;
        const points = strokePoints(stroke, budget);
        // PDFs repeat a complete path on the tiles it intersects. The clipping
        // belongs to the individual tile. Retain the source geometry if visible.
        const visible = visibleEdges(points, stroke.clip, stroke.closed);
        if (!visible) continue;
        const line = points.map(transform);
        if (
          stroke.masks?.length &&
          points.some((p) => stroke.masks!.some((poly) => !pointInPoly(p, poly)))
        ) {
          for (const span of visibleMarks(stroke, points, page.pose, 2, budget))
            if (span.length >= 2)
              paths.push({ sizes: (twins.get(key) ?? [key]).map((k) => k.size), points: span });
          continue;
        }
        if (stroke.closed && line.length) line.push(line[0]);
        if (line.length >= 2) {
          const visibleTurns: number[] = [];
          if (!stroke.closed && !stroke.masks?.length) {
            for (const [lo, hi] of visible === true ? [[0, points.length - 1]] : visible) {
              for (let i = Math.ceil(lo) + 1; i < Math.floor(hi); i++) {
                const a = line[i - 1],
                  b = line[i],
                  c = line[i + 1];
                const ab = dist(a, b),
                  bc = dist(b, c);
                if (Math.min(ab, bc) < 1) continue;
                const cosine = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (ab * bc);
                if (cosine > 0 && cosine < Math.cos(Math.PI / 12)) visibleTurns.push(i);
              }
            }
          }
          paths.push({
            sizes: (twins.get(key) ?? [key]).map((k) => k.size),
            points: line,
            visibleTurns,
          });
        }
      }
    }
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
    return { paths: [], unnamed: [] };
  }
  return { paths, unnamed };
}
