import { describe, expect, it } from 'vitest';
import { separateOverlappingFlatPanels } from './fashioncraft-input';

const square = (x: number, z: number, size = 0.5) =>
  [
    [x, 0, z],
    [x + size, 0, z],
    [x + size, size, z],
    [x, size, z],
  ].flatMap((p) => [...p, 0]);

describe('separateOverlappingFlatPanels', () => {
  it('steps an overlapping flat piece off the shared plane', () => {
    const world = new Float32Array([...square(0, 0.37), ...square(0.42, 0.37), ...square(2, 0.37)]);
    const ranges = [0, 4, 8].map((vertexOffset) => ({ vertexOffset, vertexCount: 4 }));
    separateOverlappingFlatPanels(world, ranges);
    expect(world[2]).toBeCloseTo(0.37);
    expect(world[4 * 4 + 2]).toBeCloseTo(0.385);
    expect(world[8 * 4 + 2]).toBeCloseTo(0.37);
  });

  it('leaves pieces with depth in place', () => {
    const deep = square(0, 0.37);
    deep[2] = 0.2;
    const world = new Float32Array([...square(0, 0.37), ...deep]);
    separateOverlappingFlatPanels(world, [
      { vertexOffset: 0, vertexCount: 4 },
      { vertexOffset: 4, vertexCount: 4 },
    ]);
    expect(world[4 * 4 + 6]).toBeCloseTo(0.37);
  });
});
