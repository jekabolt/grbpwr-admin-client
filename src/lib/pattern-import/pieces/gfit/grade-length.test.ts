import { expect, it } from 'vitest';
import { measureOffGrade } from './silent';

it('measures the neighbour share by arc length independently of vertex density', () => {
  const top = [
    { x: 10, y: 2 },
    { x: 0, y: 2 },
  ];
  for (const count of [1, 20, 100]) {
    const bottom = Array.from({ length: count + 1 }, (_, i) => ({ x: (10 * i) / count, y: 0 }));
    const r = measureOffGrade(
      [...bottom, ...top],
      (p) => p.y === 0,
      (p) => p.x < 3,
    );
    expect(r?.lenMm).toBeCloseTo(10);
    expect(r?.neighbour).toBeCloseTo(0.3);
  }
});
it('counts the closing edge and ignores duplicate vertices and empty runs', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: 0, y: 1 },
  ];
  expect(
    measureOffGrade(
      points,
      (p) => p.x === 0,
      () => true,
    ),
  ).toEqual({ lenMm: 1, neighbour: 1 });
  expect(
    measureOffGrade(
      points,
      () => false,
      () => true,
    ),
  ).toBeUndefined();
  expect(
    measureOffGrade(
      [],
      () => true,
      () => true,
    ),
  ).toBeUndefined();
});
