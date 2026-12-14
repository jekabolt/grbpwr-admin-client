import { describe, expect, it } from 'vitest';
import { originalGripAreas } from './grip-area';

describe('grip area on the source pattern', () => {
  const vertices = [
    { flat: [0, 0] },
    { flat: [1, 0] },
    { flat: [0, 1] },
    { flat: [1, 1] },
    { flat: [0, 2] },
    { flat: [1, 2] },
  ] as const;
  const source = {
    panels: [{ id: 'a', vertexStart: 0, vertexCount: 6 }],
    vertices,
    triangles: [
      [0, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
      [3, 4, 5],
    ],
  } as const;
  it('uses the original adjacent areas at a cut and inside either triangle winding', () => {
    expect(originalGripAreas(source, source)).toBeUndefined();
    const dense = {
      panels: [{ id: 'a', vertexStart: 0, vertexCount: 10 }],
      vertices: [
        ...vertices,
        { flat: [0.25, 0.25] },
        { flat: [0.5, 0.5] },
        { flat: [0.75, 0.75] },
        { flat: [2, 1] },
      ],
    } as const;
    const { originalGripAreaM2: a } = originalGripAreas(source, dense)!;
    // Corner areas in sixths are 1, 2, 3, 3, 2, 1. The first
    // vertex sees the first three, and the next sees four.
    for (const [i, n] of [6, 9, 11, 11, 9, 6, 8, 10, 10.5, 0].entries())
      expect(a[i]).toBeCloseTo(n / 6);
  });
  it('carries the same footprint through local refinement after a global remesh', () => {
    const dense = {
      panels: [{ id: 'a', vertexStart: 0, vertexCount: 7 }],
      vertices: [...vertices, { flat: [0.5, 0.5] }],
      triangles: [[0, 1, 6], [1, 3, 6], [3, 2, 6], [2, 0, 6], ...source.triangles.slice(2)],
    } as const;
    const grip = originalGripAreas(source, dense)!;
    const refined = {
      panels: [{ id: 'a', vertexStart: 0, vertexCount: 8 }],
      vertices: [...dense.vertices, { flat: [0.25, 0.25] }],
    } as const;
    const held = originalGripAreas({ ...dense, ...grip }, refined)!;
    expect(held.originalGripAreaM2.slice(0, 7)).toEqual(grip.originalGripAreaM2);
    expect(held.originalGripAreaM2[7]).toBeCloseTo(8 / 6);
  });
  it('keeps coincident cuts separate through panel reordering', () => {
    const cut = {
      panels: [...source.panels, { id: 'b', vertexStart: 6, vertexCount: 3 }],
      vertices: [...vertices, ...vertices.slice(0, 3)],
      triangles: [...source.triangles, [6, 7, 8]],
    } as const;
    const dense = {
      panels: [
        { id: 'b', vertexStart: 0, vertexCount: 4 },
        { id: 'a', vertexStart: 4, vertexCount: 6 },
      ],
      vertices: [...vertices.slice(0, 3), { flat: [0.25, 0.25] }, ...vertices],
    } as const;
    const { originalGripAreaM2: area } = originalGripAreas(cut, dense)!;
    expect(area.slice(0, 4)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(area.slice(4)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
