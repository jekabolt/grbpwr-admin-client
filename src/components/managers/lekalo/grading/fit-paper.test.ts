import { expect, it } from 'vitest';
import { fitPaper, movePaper, paperBox } from './fit-paper';

it('preserves one physical scale for a pair with different drawing origins', () => {
  const first = { x: -218.4, y: 354, w: 428, h: 516 };
  const second = { ...first, x: 853.7, y: -632 };
  const view = movePaper(fitPaper, 3, { x: -0.31, y: 0.22 });
  const [x, y, w, h] = paperBox(first, view).split(' ').map(Number);
  const [a, b, c, d] = paperBox(second, view).split(' ').map(Number);
  expect(c).toBe(w);
  expect(d).toBe(h);
  expect(a - x).toBeCloseTo(second.x - first.x, 9);
  expect(b - y).toBeCloseTo(second.y - first.y, 9);
  expect((first.x - first.w * 0.31 - x) / w).toBeCloseTo(0.19, 9);
  expect((first.y + first.h * 0.22 - y) / h).toBeCloseTo(0.72, 9);
});

it('keeps the pinched location under the moving midpoint, including after a drag', () => {
  const a = { x: 0.08, y: 0.21 },
    b = { x: -0.13, y: 0.1 };
  const base = movePaper(fitPaper, 2, { x: -0.24, y: -0.08 });
  const zoomed = movePaper(base, 1.8, a, b);
  const moved = movePaper(zoomed, 1, b, a);
  for (const key of ['x', 'y'] as const) {
    const position = base[key] + a[key] / base.zoom;
    expect(zoomed[key] + b[key] / zoomed.zoom).toBeCloseTo(position, 10);
    expect(moved[key] + a[key] / moved.zoom).toBeCloseTo(position, 10);
  }
});

it('limits over-pan, ignores zero pinch spans and recentres on fit', () => {
  const view = movePaper(fitPaper, 200, { x: 6, y: -11 });
  expect(view.zoom).toBe(12);
  expect(view.x + 0.5 / view.zoom).toBeCloseTo(0.5);
  expect(view.y - 0.5 / view.zoom).toBeCloseTo(-0.5);
  for (const factor of [NaN, Infinity, -2, 0]) expect(movePaper(view, factor)).toBe(view);
  expect(movePaper(view, 1 / 12)).toBe(fitPaper);
});
