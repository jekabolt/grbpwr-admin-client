import { expect, it } from 'vitest';
import { corners, type LayerPress } from './iron';
import { pressEdgeCuts } from './sheet-press';

const upper = {
  pieceId: 'outer',
  kind: 'area' as const,
  points: corners({ x: 2, y: -2 }, { x: 8, y: 2 }),
};
const early: LayerPress = {
  id: 'press',
  upper,
  lower: { ...upper, pieceId: 'inner' },
  side: 1,
  beforePlay: true,
};
const line = (x: number, x2: number, presses = [early], y = 0) =>
  pressEdgeCuts(upper, { x, y }, { x: x2, y }, presses);

it('samples only inside the covered portion of the edge in either direction', () => {
  expect(line(0, 8)).toEqual([0.625]);
  expect(line(8, 0)).toEqual([0.375]);
  expect(line(0, 10)).toEqual([0.5]);
  expect(line(0, 10, [early, early])).toEqual([0.5]);
  expect(line(0, 10, [early], 2)).toEqual([0.5]);
  expect(pressEdgeCuts(upper, { x: 2, y: -6 }, { x: 2, y: 2 }, [early])).toEqual([0.75]);
});

it('preserves unpressed edges, complete coverage, tangent hits and the lower panel', () => {
  expect(line(2, 8)).toEqual([]);
  expect(line(3, 5)).toEqual([]);
  expect(line(1, 2)).toEqual([]);
  expect(line(0, 0)).toEqual([]);
  expect(line(0, 10, [])).toEqual([]);
  expect(line(0, 10, [{ ...early, beforePlay: undefined }])).toEqual([]);
  expect(line(0, 10, [{ ...early, upper: { ...upper, kind: 'line', widthMm: 2 } }])).toEqual([]);
  expect(pressEdgeCuts(early.lower, { x: 0, y: 0 }, { x: 10, y: 0 }, [early])).toEqual([]);
  expect(pressEdgeCuts(upper, { x: 0, y: 0 }, { x: 4, y: 4 }, [early])).toEqual([]);
});

it('keeps disjoint intervals separate but does not split a continuous area at a vertex', () => {
  const points = [
    [1, -1],
    [3, -1],
    [3, 1],
    [7, 1],
    [7, -1],
    [9, -1],
    [9, 2],
    [5, 2],
    [1, 2],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  const concave = { ...early, upper: { ...upper, points } };
  expect(line(0, 10, [concave])).toEqual([0.2, 0.8]);
  expect(line(1, 9, [concave], 1)).toEqual([]);
  expect(line(1, 9, [concave], 2)).toEqual([]);
});

it('counts coverage along the outline even when projection has floating point roundoff', () => {
  const x = 32.81556601682678,
    y = 49.45061601395719;
  const boundary = { ...early, upper: { ...upper, points: corners({ x: 0, y: 0 }, { x, y }) } };
  const a = 12.829597359775263,
    b = -9.885370197179933;
  expect(line(a, b, [boundary], y)[0]).toBeCloseTo(a / (a - b) / 2);
  expect(line(b, a, [boundary], y)[0]).toBeCloseTo(1 - a / (a - b) / 2);
});
