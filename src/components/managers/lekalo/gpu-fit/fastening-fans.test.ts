import { expect, it } from 'vitest';
import type { FashionCraftFinishedScene as Scene } from '../fashioncraft-finished-back';
import { fasteningFans } from './fastening-fans';

function sample(): Scene {
  const vertices = (
    [
      [-2, 0],
      [2, 0],
      [0, 0.1],
      [0, -1],
    ] as const
  ).map((flat) => ({ flat, world: [...flat, 0] as const }));
  return {
    version: 1,
    vertices,
    triangles: [
      [0, 1, 2],
      [1, 0, 3],
    ],
    panels: [{ id: 'p', vertexStart: 0, vertexCount: 4 }],
    seams: [],
    facingTacks: [],
    layerTacks: [],
    closures: [
      {
        id: 'x',
        a: { vertices: [0, 1, 2], weights: [0, 0, 1] },
        b: { vertices: [1, 0, 3], weights: [0, 0, 1] },
      },
    ],
    body: { vertices: [], triangles: [] },
  };
}

it('turns the common diagonal of obtuse neighbours without moving either attachment', () => {
  const input = sample();
  const out = fasteningFans(input);
  expect(out.vertices).toBe(input.vertices);
  expect(input.triangles).toEqual([
    [0, 1, 2],
    [1, 0, 3],
  ]);
  // Cyclic rotations preserve the orientation of a material triangle.
  const oriented = out.triangles.map((t) => {
    const j = t.indexOf(Math.min(...t));
    return [...t.slice(j), ...t.slice(0, j)];
  });
  expect(oriented).toEqual([
    [0, 3, 2],
    [1, 2, 3],
  ]);
  const { a, b } = out.closures[0]!;
  for (const [point, index] of [
    [a, 2],
    [b, 3],
  ] as const) {
    expect(out.triangles).toContainEqual(point.vertices);
    expect(point.vertices[point.weights.indexOf(1)]).toBe(index);
  }
  expect(fasteningFans(out)).toBe(out);
});

it('preserves perimeter faces, an existing opposite edge and a folded or stitched chart', () => {
  const base = sample();
  const scenes: Scene[] = [
    { ...base, triangles: [base.triangles[0]!] },
    { ...base, triangles: [...base.triangles, [2, 3, 0]] },
    {
      ...base,
      seams: [
        {
          id: 's',
          operation: 1,
          pairs: [
            [0, 2],
            [1, 3],
          ],
        },
      ],
    },
    { ...base, elasticLines: [{ vertices: [0, 1], ratio: 1, strength: 1 }] },
    {
      ...base,
      foldLines: [
        {
          id: 'l',
          panels: ['p'],
          path: [
            [-2, 0],
            [2, 0],
          ],
          angle: 90,
          toward: 'outside',
          side: 1,
          pressed: true,
        },
      ],
    },
    {
      ...base,
      triangles: [
        [0, 1, 2],
        [0, 1, 3],
      ],
    },
  ];
  for (const s of scenes) expect(fasteningFans(s)).toBe(s);
});

it('keeps barycentric stitches and the original face when a neighbour is acute', () => {
  const base = sample();
  const tack = {
    ...base.closures[0]!,
    a: { vertices: [0, 1, 2] as const, weights: [0.2, 0.2, 0.6] as const },
  };
  const stitched = { ...base, layerTacks: [tack] };
  expect(fasteningFans(stitched)).toBe(stitched);
  const acute = {
    ...base,
    vertices: base.vertices.map((v, i) => (i === 3 ? { ...v, flat: [0, -4] as const } : v)),
  };
  expect(fasteningFans(acute)).toBe(acute);
});
