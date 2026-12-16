import { readRowSwatches } from './row-swatches';
// PDF page coordinates are y-up. Read the label and its sample in the label's own frame.
import type { IRPage, IRText, PtMm, Style } from '../types';
import { readTiles, curvePoints, type Tile } from './printed-glyph';
import { WorkBudget } from '../adapters/budget';
import { segNearest } from '../chains/geom';
import { parseSizeToken } from './tokens';

export type PrintedDash = { size: string; dash: number[]; width: number };
type Label = { size: string; text: IRText; center: PtMm };
const center = (b: IRText['bbox']) => ({ x: (b.maxX + b.minX) / 2, y: (b.maxY + b.minY) / 2 });
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
function labels(page: IRPage): Label[] {
  return page.texts.flatMap((text) => {
    const m = /^SIZE\s+(\S+)$/i.exec(text.text.trim());
    const size = m && parseSizeToken(m[1], true);
    return size ? [{ size: size.label, text, center: center(text.bbox) }] : [];
  });
}
function frame(angle: number) {
  const rad = (angle * Math.PI) / 180,
    u = Math.cos(rad),
    v = Math.sin(rad);
  return (p: PtMm) => ({ x: p.x * u + p.y * v, y: p.x * v - p.y * u });
}
function pen(style: Style, size: string): PrintedDash {
  const dash = (style.dash ?? []).map((x) => (x < 0.02 ? 0 : x));
  while (dash.length > 2 && !dash.at(-1) && !dash.at(-2)) dash.splice(-2);
  return { size, dash, width: style.widthMm };
}

function blockSamples(page: IRPage, labs: Label[], budget: WorkBudget) {
  const directions = new Map<number, number>();
  for (const l of labs) {
    const q = (Math.round(l.text.rotationDeg / 90) + 4) % 4;
    directions.set(q, (directions.get(q) ?? 0) + 1);
  }
  const q = [...directions].sort((a, b) => b[1] - a[1])[0][0];
  const project = frame(q * 90);
  const rows = labs.map((l) => ({
    size: l.size,
    x: project(l.text.anchor).x,
    y: project(l.center).y,
  }));
  const columns = new Map<number, Set<number>>();
  for (const r of rows) {
    const col = Math.round(r.x / 5);
    if (!columns.has(col)) columns.set(col, new Set());
    columns.get(col)!.add(Math.round(r.y * 10) / 10);
  }
  const gaps: number[] = [];
  for (const col of columns.values()) {
    const ys = [...col].sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) gaps.push(ys[i] - ys[i - 1]);
  }
  if (gaps.length && median(gaps) < 2.5) return null;
  const samples = page.paths
    .flatMap((path) => {
      const style = page.styles[path.style];
      if (!style?.dash?.length || style.fill || path.pts.length < 2) return [];
      let x = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
      for (const pt of path.pts) {
        const p = project(pt);
        x = Math.min(x, p.x);
        right = Math.max(right, p.x);
        top = Math.min(top, p.y);
        bottom = Math.max(bottom, p.y);
      }
      return [{ x, y: (top + bottom) / 2, width: right - x, pen: pen(style, '') }];
    })
    .sort((a, b) => a.y - b.y);
  const spans = new Map<string, number>();
  const drops: number[] = [];
  const pairs = rows.flatMap((row) => {
    budget.spend(samples.length, 'legend swatches');
    const groups: (typeof samples)[] = [];
    for (const s of samples) {
      if (s.y - row.y <= 0.6 || s.y - row.y >= 4.2 || s.x - row.x <= -4 || s.x - row.x >= 50)
        continue;
      const last = groups.at(-1);
      if (last && Math.abs(last[0].y - s.y) < 0.5) last.push(s);
      else groups.push([s]);
    }
    if (groups.length) spans.set(row.size, Math.max(...groups.flat().map((s) => s.width)));
    const picks = groups.map(
      (g) => g.sort((a, b) => b.pen.dash.length - a.pen.dash.length || b.width - a.width)[0],
    );
    if (picks.length === 1) drops.push(picks[0].y - row.y);
    return picks.map((s) => ({ size: row.size, s, drop: s.y - row.y }));
  });
  const drop = drops.length ? median(drops) : 2;
  const used = new Set<string>(),
    found = new Map<string, PrintedDash>();
  pairs.sort(
    (a, b) => Math.abs(a.drop - drop) - Math.abs(b.drop - drop) || a.size.localeCompare(b.size),
  );
  for (const p of pairs) {
    const id = Math.round(p.s.y * 10) + '/' + Math.round(p.s.x);
    if (found.has(p.size) || used.has(id) || Math.abs(p.drop - drop) > 1.6) continue;
    used.add(id);
    found.set(p.size, { ...p.s.pen, size: p.size });
  }
  const tiles = readTiles(page, rows, project, spans, budget);
  for (const t of tiles) found.delete(t.size);
  return { found, tiles };
}

function inlineSamples(
  pages: { page: IRPage; labs: Label[] }[],
  found: Map<string, PrintedDash>,
  budget: WorkBudget,
) {
  const votes = new Map<string, Map<string, { pen: PrintedDash; count: number }>>();
  for (const { page, labs } of pages) {
    const missing = labs
      .filter((l) => !found.has(l.size))
      .map((l) => ({
        ...l,
        ux: Math.cos((l.text.rotationDeg * Math.PI) / 180),
        uy: Math.sin((l.text.rotationDeg * Math.PI) / 180),
        distance: Infinity,
        style: -1,
      }));
    if (!missing.length) continue;
    const curves = new Map(page.guardSources?.map((s) => [s.path, s.curves]));
    for (const path of page.paths) {
      const style = page.styles[path.style];
      if (!style?.dash?.length || style.fill) continue;
      const pts = curvePoints(path.pts, curves.get(path.id));
      budget.spend(pts.length * missing.length, 'inline size labels');
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1],
          b = pts[i],
          dx = b.x - a.x,
          dy = b.y - a.y,
          len = Math.hypot(dx, dy);
        if (len <= (0.5 * 25.4) / 72) continue;
        for (const l of missing) {
          if (Math.abs(dx * l.ux + dy * l.uy) < 0.97 * len) continue;
          const d = segNearest(l.center, a, b).d;
          if (d <= 4 && d < l.distance) {
            l.distance = d;
            l.style = path.style;
          }
        }
      }
    }
    for (const l of missing) {
      if (l.style < 0) continue;
      const p = pen(page.styles[l.style], l.size);
      p.width = +p.width.toFixed(2);
      p.dash = p.dash.map((x) => +x.toFixed(2));
      if (p.dash.length < 2) continue;
      const id = JSON.stringify([p.dash, p.width]);
      const byPen = votes.get(l.size) ?? new Map<string, { pen: PrintedDash; count: number }>();
      const vote = byPen.get(id) ?? { pen: p, count: 0 };
      vote.count++;
      byPen.set(id, vote);
      votes.set(l.size, byPen);
    }
  }
  for (const [size, byPen] of votes) {
    const entries = [...byPen.values()].sort((a, b) => b.count - a.count);
    const top = entries[0];
    if (top.count >= 2 && top.count * 2 >= entries.reduce((sum, e) => sum + e.count, 0))
      found.set(size, top.pen);
  }
}

export function readPrintedLegend(pages: IRPage[]) {
  try {
    const legend = readLegend(pages, new WorkBudget());
    if (legend.dashes.length || legend.tiles.length) return legend;
    const tables = pages.map(readRowSwatches).filter((rows) => rows.length);
    return tables.length === 1 ? { ...legend, swatches: tables[0] } : legend;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
    return { dashes: [], tiles: [] };
  }
}
function readLegend(pages: IRPage[], budget: WorkBudget) {
  const labelled = pages.map((page) => ({ page, labs: labels(page) })).filter((p) => p.labs.length);
  const sizes = new Set(labelled.flatMap((p) => p.labs.map((l) => l.size)));
  const threshold = Math.max(4, Math.floor(sizes.size / 2));
  let found = new Map<string, PrintedDash>();
  let tiles: Tile[] = [];
  const miniatures = new Set<IRPage>();
  for (const { page, labs } of labelled.slice().sort((a, b) => b.labs.length - a.labs.length)) {
    if (new Set(labs.map((l) => l.size)).size < threshold) continue;
    const block = blockSamples(page, labs, budget);
    if (block) {
      found = block.found;
      tiles = block.tiles;
      break;
    }
    miniatures.add(page);
  }
  if (found.size + tiles.length < threshold)
    inlineSamples(
      labelled
        .filter((p) => !miniatures.has(p.page))
        .map((p) => ({ ...p, labs: p.labs.filter((l) => !tiles.some((t) => t.size === l.size)) })),
      found,
      budget,
    );
  return { dashes: [...found.values()], tiles };
}
