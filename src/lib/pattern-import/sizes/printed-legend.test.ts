import { describe, expect, it } from 'vitest';
import type { IRPage, PtMm, Style } from '../types';
import { readPrintedLegend } from './printed-dash';
import { readGlyphInk } from './glyph-ink';
import { glyphsOf, type Tile } from './printed-glyph';

const style: Style = {
  id: 0,
  widthMm: 0.4,
  strokeRgb: [0, 0, 0],
  dash: [2, 1],
  fill: false,
  clip: null,
  layer: null,
};
function drawing(): IRPage {
  return {
    file: 'pdf',
    page: 0,
    widthMm: 100,
    heightMm: 100,
    paths: [],
    texts: [],
    styles: [style],
    rasters: [],
    layers: [],
  };
}
function path(page: IRPage, pts: PtMm[], styleId = 0, closed = false) {
  const id = page.paths.length;
  page.paths.push({
    id,
    pts,
    closed,
    style: styleId,
    src: { file: page.file, page: page.page, op: id, sub: 0 },
  });
}
function label(page: IRPage, text: string, at: PtMm, rotationDeg: number) {
  const id = page.texts.length;
  page.texts.push({
    id,
    text,
    anchor: at,
    bbox: { minX: at.x, minY: at.y, maxX: at.x, maxY: at.y },
    fontSizeMm: 2,
    rotationDeg,
    layer: null,
    src: { file: 'pdf', page: page.page, op: id, sub: 0 },
  });
}
function block(spacing: number, rotation: number) {
  const page = drawing(),
    rad = (rotation * Math.PI) / 180;
  const point = (x: number, y: number) => ({
    x: 50 + x * Math.cos(rad) - y * Math.sin(rad),
    y: 50 + x * Math.sin(rad) + y * Math.cos(rad),
  });
  for (let i = 0; i < 4; i++) {
    label(page, 'SIZE ' + 2 * i, point(0, -spacing * i), rotation);
    page.styles[i] = { ...style, id: i, dash: [i + 2, 1] };
    path(page, [point(0, -spacing * i - 2), point(10, -spacing * i - 2)], i);
  }
  return page;
}

describe('printed PDF legend', () => {
  it.each([0, 90, 180, 270])(
    'reads the full-size rows at %i degrees past a miniature cover',
    (angle) => {
      const { dashes, tiles } = readPrintedLegend([block(1, 0), block(5, angle)]);
      expect(tiles).toEqual([]);
      expect(Object.fromEntries(dashes.map((d) => [d.size, d.dash]))).toEqual({
        '0': [2, 1],
        '2': [3, 1],
        '4': [4, 1],
        '6': [5, 1],
      });
    },
  );
  it('only accepts a repeated inline vote from the nearest parallel stroke', () => {
    const page = drawing();
    page.styles.push({ ...style, id: 1, dash: [8, 1] });
    for (const y of [10, 30]) {
      label(page, 'SIZE 4/6', { x: 10, y }, 0);
      path(
        page,
        [
          { x: 10, y: y - 3 },
          { x: 10, y: y + 3 },
        ],
        1,
      );
      path(page, [
        { x: 1, y: y + 1 },
        { x: 20, y: y + 1 },
      ]);
    }
    label(page, 'SIZE 8/10', { x: 10, y: 30 }, 0);
    expect(readPrintedLegend([page]).dashes).toEqual([{ size: '4/6', dash: [2, 1], width: 0.4 }]);
    expect(readPrintedLegend([block(1, 0)]).dashes).toEqual([]);
  });
  it('keeps the size of a repeated two-mark pattern inside a longer PDF paint run', () => {
    const page = drawing();
    page.styles = [{ ...style, dash: null }];
    function mark(x: number, length: number) {
      path(page, [
        { x: x - length / 2, y: 10 },
        { x: x + length / 2, y: 10 },
      ]);
    }
    for (const x of [4, 8, 12]) {
      mark(x, 0.4);
      mark(x + 1, 1.3);
    }
    for (let x = 16; x < 76; x += 2) mark(x, 0.8);
    const glyphs = glyphsOf(page);
    const slot = (i: number, dx: number) => ({
      type: glyphs[i].type,
      per: glyphs[i].per,
      area: glyphs[i].area,
      dx,
      dy: 0,
    });
    const ink = readGlyphInk(page, [
      { size: 'S', period: 4, slots: [slot(0, 0), slot(1, 1)] },
      { size: 'M', period: 2, slots: [slot(6, 0)] },
    ]);
    expect(ink.map((g) => g.size)).toEqual([...Array(6).fill('S'), ...Array(30).fill('M')]);
  });
  it('preserves separate PDF objects when a neighbouring repeat already has its own mark', () => {
    const page = drawing();
    page.styles = [{ ...style, dash: null }];
    function mark(x: number, y: number, length: number) {
      path(page, [
        { x: x - length / 2, y },
        { x: x + length / 2, y },
      ]);
    }
    for (let y = 10; y <= 58; y += 2) mark(30, y, y === 34 ? 0.4 : 1);
    for (let x = 10; x <= 50; x += 2) mark(x + 0.2, 34, 0.4);
    const glyphs = glyphsOf(page);
    const tiles = [0, 25].map((i) => ({
      size: i === 0 ? 'M' : 'S',
      period: 2,
      slots: [{ type: glyphs[i].type, per: glyphs[i].per, area: glyphs[i].area, dx: 0, dy: 0 }],
    }));
    const ink = readGlyphInk(page, tiles);
    expect(ink[12].size).toBe('M');
    expect(ink[35].size).toBe('S');
  });
  it('identifies large filled marks by their tile and clips away hidden marks', () => {
    const page = drawing();
    page.styles = [{ ...style, fill: true, dash: null, widthMm: 0, clip: 'mask' }];
    page.glyphClips = {
      mask: {
        box: { minX: 0, maxX: 100, minY: 0, maxY: 100 },
        masks: [
          [
            { x: 0, y: 0 },
            { x: 30, y: 0 },
            { x: 30, y: 20 },
            { x: 0, y: 20 },
          ],
        ],
      },
    };
    for (let i = 0; i < 12; i++) {
      const x = 5 + i * 4;
      path(
        page,
        [
          { x: x - 1.1, y: 9 },
          { x: x + 1.1, y: 9 },
          { x: x + 1.1, y: 11 },
          { x: x - 1.1, y: 11 },
        ],
        0,
        true,
      );
    }
    const g = glyphsOf(page)[0];
    const tile: Tile = {
      size: 'M',
      period: 4,
      slots: [{ type: 'f', per: g.per, area: g.area, dx: 0, dy: 0 }],
    };
    const ink = readGlyphInk(page, [tile]);
    expect(ink.map((s) => s.size)).toEqual(Array(7).fill('M'));
    expect(ink[0].filledOutline).toEqual(g.outline);
    expect(ink.at(-1)?.filledOutline).toBeUndefined(); // the last symbol straddles the clip
    expect(ink.map((s) => s.marks[0].x)).toEqual([5, 9, 13, 17, 21, 25, 29]);
  });
});
