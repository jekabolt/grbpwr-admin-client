import { describe, it, expect } from 'vitest';
import { seamLayout, seamCamera } from './seam-layout';
import { movePaper, fitPaper, paperBox } from './fit-paper';

const box = (minX: number, minY: number, maxX: number, maxY: number) => ({
  minX,
  minY,
  maxX,
  maxY,
});
const front = { outline: box(1100, 400, 1400, 1050), seam: box(1110, 416, 1135, 890) };
const back = { outline: box(-500, 2, 100, 510), seam: box(75, 30, 90, 504) };
describe('shared seam coordinates', () => {
  it('faces the matching edges without flipping or editing either pattern', () => {
    const sheet = seamLayout([front, back], false);
    const [a, b] = sheet.placed;
    expect(a.x + front.outline.minX).toBeGreaterThan(b.x + back.outline.maxX);
    expect(a.y - front.seam.minY).toBeCloseTo(b.y - back.seam.minY);
    expect(sheet.edges.w).toBeLessThan(sheet.paper.w);
    expect(sheet.placed.map((p) => p.index)).toEqual([0, 1]);
  });
  it('keeps every corner on the same board at any size and preserves local distances', () => {
    for (const [w, h] of [
      [1440, 724],
      [1180, 614],
      [600, 780],
      [390, 288],
    ]) {
      for (const parts of [[front], [front, back], [front, front, back]]) {
        const sheet = seamLayout(parts, h > w);
        const { frame, unit } = seamCamera(sheet, w, h, false, true);
        expect(frame.w / w).toBeCloseTo(frame.h / h);
        const [x, y] = paperBox(frame, fitPaper).split(' ').map(Number);
        for (const [index, p] of sheet.placed.entries()) {
          const b = parts[index].outline;
          expect((p.x + b.minX - x) / unit).toBeGreaterThan(15);
          expect((p.x + b.maxX - x) / unit).toBeLessThan(w - 15);
          expect((p.y - b.maxY - y) / unit).toBeGreaterThan(15);
          expect((p.y - b.minY - y) / unit).toBeLessThan(h - 15);
        }
        const at = { x: 0.2, y: -0.1 };
        const [left, top, width, height] = paperBox(frame, movePaper(fitPaper, 3, at))
          .split(' ')
          .map(Number);
        expect(left + 0.7 * width).toBeCloseTo(x + 0.7 * frame.w);
        expect(top + 0.4 * height).toBeCloseTo(y + 0.4 * frame.h);
      }
    }
  });
  it('packs two broad yokes above each other in portrait and keeps a zero-height seam finite', () => {
    const top = { outline: box(0, 0, 500, 130), seam: box(0, 0, 500, 0) };
    const bottom = { outline: box(0, 0, 500, 210), seam: box(0, 210, 500, 210) };
    const layout = seamLayout([top, bottom], true);
    expect(layout.vertical).toBe(true);
    expect(layout.placed[0].y).toBeLessThan(layout.placed[1].y - 210);
    expect(seamCamera(seamLayout([top], true), 600, 400, true, false).unit).toBeGreaterThan(0);
  });
});
