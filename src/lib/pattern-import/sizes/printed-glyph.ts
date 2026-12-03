import type { GuardCubic, IRPage, IRPath, PtMm, WorkBudgetLike } from '../types';
import { bboxOf, polyLen, signedArea } from '../pieces/geom';

type Shape = { type: 's' | 'f' | 'fs'; per: number; area: number };
export type Glyph = Shape & { c: PtMm; path: IRPath; outline: PtMm[] };
export type SymbolShape = {
  width?: number;
  cap?: number;
  curves?: { anchor: number; steps: number }[];
  closed?: boolean;
  type: Shape['type'];
  anchors: number;
  points: PtMm[];
};
export type Tile = {
  template?: SymbolShape[];
  size: string;
  period: number;
  slots: (Shape & { dx: number; dy: number })[];
};

export function curvePoints(pts: PtMm[], curves: GuardCubic[] | undefined) {
  if (!curves?.length) return pts;
  let index = 0;
  const out = [pts[0]];
  for (const c of curves) {
    while (index < c.from) out.push(pts[++index]);
    const a = pts[c.from],
      b = pts[c.to];
    for (let i = 1; i <= 8; i++) {
      const t = i / 8,
        u = 1 - t;
      out.push({
        x: u ** 3 * a.x + 3 * u * u * t * c.c1.x + 3 * u * t * t * c.c2.x + t ** 3 * b.x,
        y: u ** 3 * a.y + 3 * u * u * t * c.c1.y + 3 * u * t * t * c.c2.y + t ** 3 * b.y,
      });
    }
    index = c.to;
  }
  while (index + 1 < pts.length) out.push(pts[++index]);
  return out;
}

export function glyphsOf(page: IRPage): Glyph[] {
  return page.paths.flatMap((path) => {
    const style = page.styles[path.style];
    if (!style || style.dash?.length || path.pts.length < 2) return [];
    const box = bboxOf(path.pts),
      extent = Math.max(box.maxX - box.minX, box.maxY - box.minY);
    if (extent < 0.15 || extent > 30) return [];
    const outline = curvePoints(path.pts, page.glyphCurves?.[path.id]);
    const per = polyLen(outline, path.closed);
    const type = style.fill ? (style.widthMm ? 'fs' : 'f') : 's';
    const area = style.fill ? Math.abs(signedArea(outline)) : style.widthMm * per;
    return [
      {
        type,
        per,
        area,
        c: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 },
        outline,
        path,
      },
    ];
  });
}
function alike(a: Shape, b: Shape) {
  return (
    a.type === b.type &&
    Math.abs(a.per - b.per) < 0.05 * Math.max(a.per, b.per) &&
    Math.abs(a.area - b.area) < 0.08 * Math.max(a.area, b.area, 0.05)
  );
}
export function symbolShape(
  glyph: Glyph,
  curves: GuardCubic[] = [],
  project = (p: PtMm) => p,
): SymbolShape {
  const anchors = glyph.path.pts.filter((_, i) => !curves.some((c) => c.from < i && i < c.to));
  return {
    type: glyph.type,
    ...(glyph.type === 's'
      ? { width: glyph.area / glyph.per, cap: glyph.path.symbolCap ?? 0 }
      : {}),
    anchors: anchors.length,
    closed: glyph.path.closed,
    curves: curves.map((c, i) => ({
      anchor:
        c.from -
        curves.slice(0, i).reduce((sum, earlier) => sum + earlier.to - earlier.from - 1, 0),
      steps: c.to - c.from,
    })),
    points: [...anchors, ...curves.flatMap((c) => [c.c1, c.c2])].map(project),
  };
}
type SampleGlyph = Glyph & { x: number; y: number; symbol: () => SymbolShape };
function repeatingTile(row: SampleGlyph[], size: string, budget: WorkBudgetLike): Tile | null {
  // Read the step supported by the longest consecutive repeat. Periods of short
  // sequences of identical rings inside one larger tile lose to the complete row.
  let score = 0,
    period = Infinity;
  for (let n = 1; n < row.length - 1; n++) {
    budget.spend(row.length, 'legend repeats');
    for (let start = 0; start + n * 2 < row.length; start++) {
      const p = row[start + n].x - row[start].x;
      if (p < 0.8 || p > 40) continue;
      let end = start;
      while (
        end + n < row.length &&
        alike(row[end], row[end + n]) &&
        Math.abs(row[end + n].x - row[end].x - p) < 0.06 &&
        Math.abs(row[end + n].y - row[end].y) < 0.3
      )
        end++;
      budget.spend(end - start, 'legend glyph comparisons');
      // Four occurrences of the same slot form a track in the frozen reader.
      if (end - start < 2 * n + 1) continue;
      if (end - start > score || (end - start === score && p < period)) {
        score = end - start;
        period = p;
      }
    }
  }
  if (!score) return null;
  const base = row[Math.floor(row.length / 3)];
  const cycle = row.filter((g) => g.x - base.x >= -0.05 && g.x - base.x < period - 0.05);
  const slots = cycle.map((g) => ({
    type: g.type,
    per: g.per,
    area: g.area,
    dx: g.x - base.x,
    dy: g.y - base.y,
  }));
  return { size, period, slots, template: cycle.map((g) => g.symbol()) };
}
export function readTiles(
  page: IRPage,
  rows: { size: string; x: number; y: number }[],
  project: (p: PtMm) => PtMm,
  dashes: Map<string, number>,
  budget: WorkBudgetLike,
) {
  const glyphs = glyphsOf(page).map((g) => ({
    ...g,
    ...project(g.c),
    symbol: () => symbolShape(g, page.glyphCurves?.[g.path.id], project),
  }));
  const result: Tile[] = [];
  for (const row of rows) {
    budget.spend(glyphs.length + rows.length, 'legend rows');
    // Limit a column to the neighbouring column's label. A sheet may carry a key in two columns.
    const next = Math.min(
      Infinity,
      ...rows
        .filter((other) => other.x > row.x + 12 && Math.abs(other.y - row.y) < 4.2)
        .map((other) => other.x),
    );
    const band = glyphs
      .filter((g) => g.y > row.y + 0.6 && g.y < row.y + 4.2 && g.x > row.x - 4 && g.x < next - 4)
      .sort((a, b) => a.x - b.x);
    const candidates: SampleGlyph[][] = [];
    for (const g of band) {
      const last = candidates.find(
        (r) => Math.abs(r[0].y - g.y) < 0.3 && g.x - r[r.length - 1].x <= 12,
      );
      if (last) last.push(g);
      else if (g.x < row.x + 12) candidates.push([g]);
    }
    for (const gs of candidates.sort((a, b) => b.length - a.length)) {
      if ((dashes.get(row.size) ?? 0) >= 0.6 * (gs[gs.length - 1].x - gs[0].x)) continue;
      const tile = repeatingTile(gs, row.size, budget);
      if (tile) {
        result.push(tile);
        break;
      }
    }
  }
  return result;
}
