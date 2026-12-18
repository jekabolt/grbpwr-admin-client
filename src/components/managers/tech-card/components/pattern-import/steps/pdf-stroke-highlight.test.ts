import { expect, it } from 'vitest';
import { connectedInk, vectorInk } from './pdf-stroke-highlight';

it('keeps the notched mark under the pointer separate from the parallel size', () => {
  const width = 7,
    height = 5,
    data = new Uint8ClampedArray(width * height * 4).fill(255);
  const mark = (x: number, y: number) => data.fill(0, 4 * (width * y + x), 4 * (width * y + x) + 3);
  for (let i = 0; i < width; i++) {
    mark(i, 1);
    mark(i, 4);
  }
  mark(3, 0);
  const img = { width, height, data, colorSpace: 'srgb' } as ImageData;
  const hit = connectedInk(img, 2, 2, 1);
  expect(hit).toEqual({ x: 2, y: 1, path: 'M3 0h1v1h-1zM0 1h7v1h-7z' });
  expect(connectedInk(img, 2, 4, 1)?.path).toBe('M0 4h7v1h-7z');
  expect(connectedInk(img, 0, 3, 0)).toBeUndefined();
});

it('crops the nearest vector stroke around the pointer and ignores a blank click', () => {
  const lines = [new Float32Array([0, 2, 100, 2]), new Float32Array([0, 4, 100, 4])];
  expect(vectorInk(lines, { x: 20, y: 3.8 }, 0.5)).toEqual({
    at: { x: 20, y: 4 },
    path: 'M17 -4L23 -4',
  });
  expect(vectorInk(lines, { x: 20, y: 8 }, 0.5)).toBeUndefined();
});
