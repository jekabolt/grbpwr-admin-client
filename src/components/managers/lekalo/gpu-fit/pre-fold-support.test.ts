import { it, expect } from 'vitest';
import { seamSupports, travelOverSeams } from './pre-fold-support';
import type { SceneFoldLine } from './fold-terms';

const mesh = {
  uv: Float32Array.from([0, 0, 1, 0, 0.5, 0.4, 0, 2, 1, 2, 0.5, 2.4, 0, 1, 1, 1, 0.5, 0]),
  indices: [0, 1, 2, 3, 4, 5, 6, 7, 8],
};
const panels = ['a', 'b', 'base'].map((id, i) => ({ id, vertexStart: i * 3, vertexCount: 3 }));
const seam = {
  pairs: [
    [0, 6],
    [1, 7],
  ] as const,
};
const turn: SceneFoldLine = {
  id: 'bend',
  panels: ['b', 'a'],
  path: [
    [0, 2.1],
    [1, 2.1],
  ],
  side: 1,
  toward: 'outside',
  angle: 180,
  preFold: true,
  pressed: false,
};

it('uses the attached seam on the sewn ply and follows its winding', () => {
  const supports = seamSupports(mesh, panels, [seam], [turn], 0.002);
  expect(supports.map((s) => s.outerVertex)).toEqual([2]);
  expect(supports.every((s) => s.side === 1)).toBe(true);
  const reverse = seamSupports(mesh, panels, [{ pairs: [...seam.pairs].reverse() }], [turn], 0.002);
  expect(reverse).toEqual(supports);
  const inverted = seamSupports(mesh, panels, [seam], [{ ...turn, toward: 'inside' }], 0.002);
  expect(inverted.map((s) => s.side)).toEqual([-1]);
});
it('moves the supporting material point without constraining sliding or changing the final contact', () => {
  const pitch = 0.002;
  const supports = seamSupports(mesh, panels, [seam], [turn], pitch);
  const positions = new Float32Array(9 * 4);
  positions.set([1, 0, 0], 7 * 4);
  positions.set([0.5, 1, 0], 8 * 4);
  positions.set([0.5, 0.2, -1], 2 * 4);
  const data = new Float32Array(40);
  data[28] = 0.0015;
  data[32] = 1;
  data[35] = 1;
  const saved = data.slice();
  const path = travelOverSeams({ positions, terms: data.buffer }, 1, supports, pitch)!;
  const start = path.at(0);
  expect(start[16]).toBeCloseTo(0);
  expect(start[17]).toBeCloseTo(0);
  expect(start[18]).toBeCloseTo(-1);
  expect(start[8]).toBe(0);
  expect(path.at(0.5)[18]).toBeCloseTo(-0.5);
  const end = path.at(1);
  expect(end[8]).toBeCloseTo(pitch);
  expect(end[18]).toBeCloseTo(0);
  expect(end[12]).toBe(-1);
  expect(path.sliding.byteOffset).toBe(80);
  expect(data).toEqual(saved);
});

it('does not create stitches across a missing or uncovered support', () => {
  expect(seamSupports(mesh, panels, [], [turn], 0.002)).toEqual([]);
  expect(
    seamSupports(
      mesh,
      panels,
      [seam],
      [
        {
          ...turn,
          path: [
            [0, 2.3],
            [1, 2.3],
          ],
        },
      ],
      0.002,
    ),
  ).toEqual([]);
});
