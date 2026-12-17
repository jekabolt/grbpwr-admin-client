import { expect, it } from 'vitest';
import { piercedChords } from './pierced-chords';

it('tests a hinge midpoint in world space even if both endpoints clear the body', () => {
  const terms = new Uint32Array(40);
  terms.set([0, 1, 2, 3, 1, 4]);
  terms.set([0, 1, 2, 0, 0, 3], 20);
  const field = {
    boundsMin: [1, -2, 3] as [number, number, number],
    dimensions: [3, 2, 2] as [number, number, number],
    data: Float32Array.of(1, -2, 1, 1, 0, 1, 1, -2, 1, 1, 0, 1),
    step: 0.5,
  };
  const measure = (y: number) =>
    piercedChords(terms.buffer, Float64Array.of(1, y, 3, 2, y, 3.5), field);
  expect(measure(-1.75)).toEqual({ count: 1, deepest: 1 });
  expect(measure(-1.5).count).toBe(0);
  expect(measure(-3).count).toBe(0);
  terms[5] = 0;
  expect(measure(-2).count).toBe(0);
});
