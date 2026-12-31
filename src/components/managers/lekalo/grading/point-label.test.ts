import { it, expect } from 'vitest';
import { fitPointLabel } from './point-label';

it('keeps the active point, Stack anchor and combined label inside the sheet at every corner', () => {
  for (const unit of [0.18, 1, 2.4]) {
    const box = { x: 142, y: -268, w: 360 * unit, h: 270 * unit };
    for (const px of [0, 5, 35, 140, 318, 360])
      for (const py of [0, 9, 24, 200, 263, 270]) {
        for (const width of [34, 55, 216]) {
          const point = { x: box.x + px * unit, y: -box.y - py * unit };
          const offset = { x: (px < 180 ? -width - 5 : 5) * unit, y: -24 * unit };
          const fitted = fitPointLabel(box, point, unit, width * unit, offset);
          if (!fitted) throw Error(JSON.stringify({ px, py, width, unit }));
          const x = fitted.x / unit,
            y = fitted.y / unit;
          expect(px + x).toBeGreaterThanOrEqual(2.99);
          expect(py + y).toBeGreaterThanOrEqual(2.99);
          expect(px + x + width).toBeLessThanOrEqual(357.01);
          expect(py + y + 17).toBeLessThanOrEqual(267.01);
          expect(x >= 9.99 || x + width <= -9.99 || y >= 9.99 || y + 17 <= -9.99).toBe(true);
        }
      }
  }
});

it('keeps the ID above the left end of the sleeve cap in portrait', () => {
  const fitted = fitPointLabel({ x: 0, y: 0, w: 574, h: 1000 }, { x: 35, y: -457 }, 1, 34, {
    x: -39,
    y: -24,
  });
  expect(fitted).toEqual({ x: -32, y: -27 });
});

it('does not pin offscreen points to the border or draw an ID over its handle', () => {
  const box = { x: 20, y: -30, w: 72, h: 29 };
  const offset = { x: -40, y: -24 };
  expect(fitPointLabel(box, { x: 19, y: 20 }, 1, 34, offset)).toBeUndefined();
  expect(fitPointLabel(box, { x: 40, y: 31 }, 1, 34, offset)).toBeUndefined();
  expect(fitPointLabel(box, { x: 56, y: 15 }, 1, 63, offset)).toBeUndefined();
});
