import { expect, it } from 'vitest';
import { easeKnottedSeams } from './seam-ease';
it('preserves measured stations spanning an unsewn opening on a single panel', () => {
  const panels = [
    { id: 'a', vertexStart: 0, vertexCount: 7 },
    { id: 'b', vertexStart: 7, vertexCount: 8 },
  ];
  const pairs = Array.from({ length: 8 }, (_, i): [number, number] => [i < 4 ? i : i - 1, 7 + i]);
  const seam = {
    pairs,
    chainMetrics: { lengthsM: [6, 6], weightsM: [0.5, 1, 1, 0.5, 0.5, 1, 1, 0.5] },
  };
  const saved = structuredClone(seam);
  expect(easeKnottedSeams([seam], (v) => [v >= 11 ? v + 100 : v, 0], panels, new Set())).toBe(0);
  expect(seam).toEqual(saved);
});

it('keeps an authored seam junction independent of the two panel origins', () => {
  const panels = [
    { id: 'a', vertexStart: 0, vertexCount: 8 },
    { id: 'b', vertexStart: 8, vertexCount: 4 },
    { id: 'c', vertexStart: 12, vertexCount: 4 },
  ];
  const pairs = Array.from({ length: 8 }, (_, i): [number, number] => [i < 4 ? i : i - 1, 8 + i]);
  for (const swap of [true, false]) {
    const seam = { pairs: pairs.map(([a, b]): [number, number] => (swap ? [b, a] : [a, b])) };
    const saved = structuredClone(seam);
    expect(easeKnottedSeams([seam], (v) => [v >= 12 ? v + 100 : v, 0], panels, new Set())).toBe(0);
    expect(seam).toEqual(saved);
  }
});
