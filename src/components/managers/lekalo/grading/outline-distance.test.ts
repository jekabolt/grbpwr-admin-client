import { it, expect } from 'vitest';
import { outlineDistance } from './outline-distance';

const path = (...pts: number[][]) => pts.map(([x, y]) => ({ x, y }));
const square = path([0, 0], [100, 0], [100, 100], [0, 100]);
it('measures a deviation inside an edge even if every vertex lies on the other line', () => {
  // Two lower corners fall on a long edge, but the join between them is missing.
  const detour = path([0, 0], [10, 0], [10, 12], [13, 12], [13, 0], [100, 0]);
  const d = outlineDistance(path([0, 0], [100, 0]), detour, 0.05, false);
  expect(d.fromProject.mm).toBeCloseTo(1.5, 5);
  expect(d.fromProject.at.x).toBeCloseTo(11.5, 5);
  expect(d.fromFile.mm).toBe(12);
  expect(d.fromProject.upper - d.fromProject.mm).toBeLessThanOrEqual(0.0000011);
  expect(d.within).toBe(false);
});
it('covers the closing edge and distinguishes equal perimeters at different locations', () => {
  const moved = square.map(({ x, y }) => ({ x: x - 0.12, y }));
  const d = outlineDistance(square, moved, 0.1);
  expect(d.within).toBe(false);
  expect(d.fromProject.mm).toBeCloseTo(0.12);
  expect(d.fromFile.mm).toBeCloseTo(0.12);
  const notch = path([0, 0], [100, 0], [100, 100], [0, 100], [0, 91], [2, 90], [0, 89]);
  const cut = outlineDistance(square, notch, 0.05);
  expect(cut.fromProject.segment).toBe(3);
  expect(cut.fromFile.at).toEqual({ x: 2, y: 90 });
  expect(cut.fromProject.mm).toBeCloseTo(2 / Math.sqrt(5), 5);
});
it('accepts cyclic, reversed and resampled lines and resolves both sides of the limit', () => {
  const ring = path([100, 100], [100, 0], [1, 0], [0, 0], [0, 100]);
  expect(outlineDistance(square, ring, 0.001).within).toBe(true);
  for (const shift of [0.05, 0.0500003]) {
    const d = outlineDistance(
      square,
      ring.map((p) => ({ ...p, y: p.y + shift })),
      0.05,
    );
    expect(d.within).toBe(shift === 0.05);
  }
  expect(() => outlineDistance(square, [], 0.05)).toThrow(/Incomplete/);
  expect(() => outlineDistance(square, [...square, { x: NaN, y: 5 }], 0.05)).toThrow(/invalid/);
});
