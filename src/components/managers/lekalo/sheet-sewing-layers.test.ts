import { describe, expect, it } from 'vitest';
import { coversEye, sewingDepth } from './sheet-sewing-layers';

function stack(depth: number, outer: number, offset = 0) {
  const panel = (id: string, vertexStart: number) => ({ id, vertexStart, vertexCount: 3 });
  const triangle = (z: number, x: number) =>
    (
      [
        [x, 0],
        [x + 1, 0],
        [x, 1],
      ] as const
    ).map((flat) => ({ flat, world: [...flat, z] as const }));
  return {
    panels: [panel('a', 0), panel('b', 3)],
    triangles: [
      [0, 1, 2],
      [3, 5, 4],
    ] as const,
    vertices: [...triangle(depth, offset), ...triangle(outer, 0)],
  };
}

describe('contact at registered openings', () => {
  it('requires an overlapping area on the correct side on either face', () => {
    for (const sign of [-1, 1]) {
      const match = sewingDepth(stack(sign, 2 * sign));
      expect(match('a', 'b', sign < 0)).toBe(true);
      expect(match('b', 'a', sign < 0)).toBe(false);
      expect(match('a', 'b', sign > 0)).toBe(false);
      expect(match('a', 'missing', sign < 0)).toBe(false);
      expect(sewingDepth(stack(sign, sign))('a', 'b', sign < 0)).toBe(false);
      expect(sewingDepth(stack(sign, 2 * sign, 2))('a', 'b', sign < 0)).toBe(false);
    }
  });
  it('rejects a single protruding corner even when the centroid looks correct', () => {
    const mesh = stack(1, 2);
    mesh.vertices[1] = { flat: [1, 0], world: [1, 0, 2.1] };
    expect(sewingDepth(mesh)('a', 'b', false)).toBe(false);
  });
});

it('checks the individual eye even if part of the strip lies under the cover', () => {
  const mesh = stack(1, 2, 0.5);
  const at = { vertices: [0, 1, 2], weights: [0.8, 0.1, 0.1] } as const;
  expect(sewingDepth(mesh)('a', 'b', false)).toBe(true);
  expect(coversEye(mesh, 'a', 'b', at)).toBe(true);
  expect(coversEye(mesh, 'a', 'b', { ...at, weights: [0.1, 0.8, 0.1] })).toBe(false);
  expect(coversEye(stack(2, 1), 'a', 'b', at)).toBe(false);
  expect(coversEye(mesh, 'b', 'a', at)).toBe(false);
  expect(coversEye(mesh, 'a', 'removed', at)).toBe(false);
});
