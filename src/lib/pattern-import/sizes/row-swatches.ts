import type { IRPage, PtMm } from '../types';
import { bboxOf } from '../pieces/geom';
import { legendSize } from './tokens';

export type RowSwatch = { size: string; outlines: PtMm[][]; width: number };

function repeatSignature(widths: number[], types: string[], tolerance: number) {
  // A full repeated run distinguishes samples from the lines and boxes of a measurement table.
  const period = widths.findIndex(
    (_, n) =>
      n > 0 &&
      widths.length >= 2 * n &&
      widths
        .slice(n)
        .every((w, i) => Math.abs(w - widths[i]) <= tolerance && types[i] === types[i + n]),
  );
  if (period < 1) return;
  const scale = Math.max(...widths);
  const cycle = widths.slice(0, period).map((w, i) => types[i] + '/' + (w / scale).toFixed(1));
  return cycle.map((_, i) => [...cycle.slice(i), ...cycle.slice(0, i)].join(':')).sort()[0];
}
export function readRowSwatches(page: IRPage): RowSwatch[] {
  const labels = page.texts.flatMap((t) => {
    const tok = legendSize(t.text);
    return tok && !t.background && t.rotationDeg === 0 ? [{ text: t, size: tok.label }] : [];
  });
  if (labels.length < 3 || new Set(labels.map((l) => l.size)).size !== labels.length) return [];
  const left = Math.max(...labels.map((l) => l.text.bbox.minX));
  if (labels.some((l) => l.text.bbox.maxX < left)) return [];
  const glyphs = page.paths.flatMap((p) => {
    if (p.background || p.unknownPaint || !p.closed || p.pts.length < 3) return [];
    return [{ p, box: bboxOf(p.pts) }];
  });
  const rows = labels.map(({ text, size }) => {
    const b = text.bbox,
      height = b.maxY - b.minY;
    const axis = (p: PtMm, q: PtMm, tol: number) =>
      Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) <= tol;
    const shapes = glyphs
      .filter(({ box }) => box.minX > b.maxX && box.minY >= b.minY && box.maxY <= b.maxY)
      .sort((a, b) => a.box.minX - b.box.minX);
    if (!shapes.length || shapes[0].box.minX - b.maxX > height * 2) return;
    if (
      shapes.some(
        ({ p, box }, i) =>
          p.style !== shapes[0].p.style || (i > 0 && box.minX - shapes[i - 1].box.maxX > height),
      )
    )
      return;
    const outlines = shapes.map((g) => g.p.pts),
      width = page.styles[shapes[0].p.style].widthMm;
    const types = outlines.map(
      (line) =>
        line.length +
        (line.every((p, i) => axis(p, line[(i + 1) % line.length], width))
          ? 'rectilinear'
          : 'slant'),
    );
    const signature = repeatSignature(
      shapes.map((g) => g.box.maxX - g.box.minX),
      types,
      width,
    );
    if (!signature) return;
    return {
      size,
      outlines,
      width,
      signature,
      start: shapes[0].box.minX,
      end: shapes.at(-1)!.box.maxX,
      height,
    };
  });
  const valid = rows.filter((row): row is NonNullable<typeof row> => row !== undefined);
  if (
    valid.length !== labels.length ||
    new Set(valid.map((r) => r.signature)).size !== valid.length
  )
    return [];
  const h = Math.min(...valid.map((r) => r.height));
  if (
    ['start', 'end'].some((k) => {
      const xs = valid.map((r) => (k === 'start' ? r.start : r.end));
      return Math.max(...xs) - Math.min(...xs) > h;
    })
  )
    return [];
  return valid.map(({ size, outlines, width }) => ({ size, outlines, width }));
}
