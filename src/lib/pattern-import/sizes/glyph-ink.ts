import type { IRPage, PtMm } from '../types';
import { dist, pointInPoly, polyLen } from '../pieces/geom';
import { nameGlyphs } from './glyph-votes';
import { glyphsOf, type Glyph, type Tile } from './printed-glyph';
export type NamedGlyph = {
  op: number;
  sub: number;
  clip?: string;
  size: string;
  marks: PtMm[];
  filledOutline?: PtMm[];
};

function axisMarks(g: Glyph): PtMm[] {
  const pts = g.outline;
  if (g.type === 's') {
    const length = polyLen(pts, g.path.closed);
    if (g.path.closed || (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 0.15 * length))
      return [g.c];
    const out: PtMm[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        n = Math.max(1, Math.floor(dist(a, b)));
      for (let j = 0; j <= n; j++)
        out.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
    }
    return out;
  }
  if (pts.length < 3) return [g.c];
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length,
    my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (const p of pts) {
    xx += (p.x - mx) ** 2;
    yy += (p.y - my) ** 2;
    xy += (p.x - mx) * (p.y - my);
  }
  const theta = 0.5 * Math.atan2(2 * xy, xx - yy),
    u = Math.cos(theta),
    v = Math.sin(theta);
  const local = pts.map((p) => ({
    x: (p.x - mx) * u + (p.y - my) * v,
    y: (p.y - my) * u - (p.x - mx) * v,
  }));
  let lo = Infinity,
    hi = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  for (const p of local) {
    lo = Math.min(lo, p.x);
    hi = Math.max(hi, p.x);
    bottom = Math.min(bottom, p.y);
    top = Math.max(top, p.y);
  }
  const length = hi - lo;
  if (length < 2.5 || length < 2.2 * (top - bottom)) return [g.c];
  const out: PtMm[] = [],
    n = Math.max(2, Math.floor(length / 1.5));
  for (let j = 0; j <= n; j++) {
    const x = lo + length * (0.04 + (0.92 * j) / n),
      ys: number[] = [];
    for (let k = 0; k < local.length; k++) {
      const a = local[k],
        b = local[(k + 1) % local.length];
      if ((a.x - x) * (b.x - x) < 0) ys.push(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
    }
    if (ys.length !== 2 || Math.abs(ys[0] - ys[1]) < 0.15) continue;
    const y = (ys[0] + ys[1]) / 2,
      p = { x: mx + x * u - y * v, y: my + x * v + y * u };
    if (pointInPoly(p, pts)) out.push(p);
  }
  return !out.length && pointInPoly(g.c, pts) ? [g.c] : out;
}

export function readGlyphInk(page: IRPage, tiles: Tile[]): NamedGlyph[] {
  if (!tiles.length) return [];
  const glyphs = glyphsOf(page);
  const order = new Map<number, number>();
  for (const p of page.paths) if (!order.has(p.src.op)) order.set(p.src.op, order.size);
  let named: (string | undefined)[];
  try {
    named = nameGlyphs(glyphs, tiles, order);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
    return [];
  }
  return glyphs.flatMap((g, i) => {
    const size = named[i];
    if (g.path.background || g.path.unknownPaint) return [];
    const key = page.styles[g.path.style].clip;
    const clip = key ? page.glyphClips?.[key] : undefined;
    if (key && (!clip || !clip.masks)) return [];
    const visible = (p: PtMm) =>
      p.x >= 0 &&
      p.y >= 0 &&
      p.x <= page.widthMm &&
      p.y <= page.heightMm &&
      (!clip ||
        (p.x >= clip.box.minX &&
          p.x <= clip.box.maxX &&
          p.y >= clip.box.minY &&
          p.y <= clip.box.maxY &&
          clip.masks?.every((poly) => pointInPoly(p, poly))));
    const marks = axisMarks(g).filter(visible);
    return marks.length
      ? [
          {
            op: g.path.src.op,
            sub: g.path.src.sub,
            ...(key ? { clip: key } : {}),
            ...(size && g.type !== 's' && g.outline.every(visible)
              ? { filledOutline: g.outline }
              : {}),
            size: size ?? '',
            marks,
          },
        ]
      : [];
  });
}
