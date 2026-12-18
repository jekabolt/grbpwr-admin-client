/**
 * The picture of a pattern DXF for the library grid: its pieces, packed side by side.
 *
 * Packed, not drawn where the file puts them: AAMA files often stack every piece on the
 * origin, and a stack of outlines is unreadable at tile size. A block carries a piece
 * twice (cut and sewing line on different layers): the largest contour is the outline,
 * the rest and the inner geometry are drawn thin inside it.
 *
 * The same parser the nesting uses, so a file that nests is a file that previews.
 * Imported dynamically from `preview.ts`: dxf-parser stays out of the main bundle.
 */
import { area, bounds } from 'lib/nesting/geom/polygon';
import { NEST_DEFAULTS, type Pt } from 'lib/nesting/types';
import type { RawPiece } from 'lib/nesting/dxf/pieces';
import { parseFiles } from 'lib/nesting/worker/parse-files';

type Path = { pts: Pt[]; closed: boolean };
type Shape = { outline: Pt[]; lines: Path[] };

// A graded file carries every piece once per size; past this the tile is noise anyway.
const MAX_SHAPES = 60;
const EDGE = 512;
const MARGIN = 12;
// The tech card's pieces sheet draws a piece filled (piece-sheet.tsx, mark 'mapped': BLUE at 0.12,
// its outline at 0.8); the tile shows the same look.
const PIECE_FILL = 'rgba(35, 35, 255, 0.12)';
const PIECE_STROKE = 'rgba(35, 35, 255, 0.8)';

function shapesOf(raws: RawPiece[]): Shape[] {
  const byBlock = new Map<string, RawPiece[]>();
  raws.forEach((r, i) => {
    const key = r.blockName ?? `#${i}`;
    byBlock.set(key, [...(byBlock.get(key) ?? []), r]);
  });
  const shapes: { shape: Shape; size: number }[] = [];
  for (const group of byBlock.values()) {
    const sorted = [...group].sort((a, b) => Math.abs(area(b.poly)) - Math.abs(area(a.poly)));
    const [main, ...rest] = sorted;
    if (!main || main.poly.length < 3) continue;
    const lines: Path[] = [
      ...rest.map((r) => ({ pts: r.poly, closed: true })),
      ...main.inner.map((p) => ({ pts: p.pts, closed: p.closed })),
    ];
    shapes.push({ shape: { outline: main.poly, lines }, size: Math.abs(area(main.poly)) });
  }
  return shapes
    .sort((a, b) => b.size - a.size)
    .slice(0, MAX_SHAPES)
    .map((s) => s.shape);
}

type Placed = { shape: Shape; dx: number; dy: number };

/** Shelf packing into a roughly square sheet; y grows down (canvas), pieces flipped. */
function pack(shapes: Shape[]): { placed: Placed[]; w: number; h: number } {
  const boxes = shapes.map((shape) => {
    const b = bounds(shape.outline);
    return { shape, b, w: b.maxX - b.minX, h: b.maxY - b.minY };
  });
  boxes.sort((a, b) => b.h - a.h);
  const total = boxes.reduce((t, x) => t + x.w * x.h, 0);
  const widest = boxes.reduce((m, x) => Math.max(m, x.w), 0);
  const rowW = Math.max(widest, Math.sqrt(total * 1.3));
  const gap = rowW * 0.03;
  const placed: Placed[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let maxW = 0;
  for (const p of boxes) {
    if (x > 0 && x + p.w > rowW) {
      x = 0;
      y += rowH + gap;
      rowH = 0;
    }
    // Canvas y runs down, the drawing's up: flip each piece inside its own row slot.
    placed.push({ shape: p.shape, dx: x - p.b.minX, dy: y + p.b.maxY });
    x += p.w + gap;
    rowH = Math.max(rowH, p.h);
    maxW = Math.max(maxW, x - gap);
  }
  return { placed, w: maxW, h: y + rowH };
}

function path(ctx: CanvasRenderingContext2D, pts: Pt[], closed: boolean, tx: (p: Pt) => Pt) {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const q = tx(p);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  if (closed) ctx.closePath();
}

function trace(ctx: CanvasRenderingContext2D, pts: Pt[], closed: boolean, tx: (p: Pt) => Pt) {
  if (pts.length < 2) return;
  path(ctx, pts, closed, tx);
  ctx.stroke();
}

/** Draws the pieces of a DXF; null when the file has none (a drawing, a binary DXF, a DWG). */
export async function previewFromDxf(file: File): Promise<HTMLCanvasElement | null> {
  const warnings: string[] = [];
  const { raws } = parseFiles(
    await file.arrayBuffer(),
    { unit: 'auto', tol: NEST_DEFAULTS.tol, tolChain: NEST_DEFAULTS.tolChain },
    warnings,
  );
  const shapes = shapesOf(raws);
  if (!shapes.length) return null;
  const { placed, w, h } = pack(shapes);
  if (!(w > 0 && h > 0)) return null;

  const k = (EDGE - 2 * MARGIN) / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k + 2 * MARGIN));
  canvas.height = Math.max(1, Math.round(h * k + 2 * MARGIN));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = 'round';

  for (const { shape, dx, dy } of placed) {
    const tx = (p: Pt): Pt => ({ x: MARGIN + (p.x + dx) * k, y: MARGIN + (dy - p.y) * k });
    path(ctx, shape.outline, true, tx);
    ctx.fillStyle = PIECE_FILL;
    ctx.fill();
    ctx.strokeStyle = '#666666';
    ctx.lineWidth = 0.75;
    shape.lines.forEach((l) => trace(ctx, l.pts, l.closed, tx));
    ctx.strokeStyle = PIECE_STROKE;
    ctx.lineWidth = 1.5;
    trace(ctx, shape.outline, true, tx);
  }
  return canvas;
}
