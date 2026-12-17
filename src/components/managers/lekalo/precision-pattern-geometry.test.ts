import { expect, it } from 'vitest';
import {
  alignedPatternPoints,
  equalPatternDivision,
  parallelPatternPath,
  sourcePatternPoint,
} from './precision-pattern-geometry';

it('computes a 12 mm parallel on either side while keeping adjacent edges in parallel', () => {
  const corner = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 50 },
  ];
  expect(parallelPatternPath(corner, 12, 'left')).toEqual([
    { x: 0, y: 12 },
    { x: 88, y: 12 },
    { x: 88, y: 50 },
  ]);
  expect(parallelPatternPath(corner, 12, 'right')).toEqual([
    { x: 0, y: -12 },
    { x: 112, y: -12 },
    { x: 112, y: 50 },
  ]);
  expect(parallelPatternPath(corner, 120, 'left')).toBeUndefined();
  expect(parallelPatternPath(corner, 0, 'left')).toBeUndefined();
});

it('divides along the path and identifies an existing station exactly', () => {
  const result = equalPatternDivision(
    [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ],
    4,
  )!;
  expect(result.lengthMm).toBe(10);
  expect(result.divisions).toEqual([
    { segment: 0, ratio: 0.5, at: { x: 10, y: 0 } },
    { segment: 0, ratio: 1, at: { x: 20, y: 0 } },
    { segment: 1, ratio: 0.5, at: { x: 20, y: 10 } },
  ]);
});

it('aligns to the first point and resolves the aligned sewing point in the source chart', () => {
  const vertices = [
    { x: 5, y: 15 },
    { x: 11, y: 14 },
    { x: 19, y: 16 },
  ];
  expect(alignedPatternPoints(vertices, 'horizontal')).toEqual(
    vertices.map(({ x }) => ({ x, y: 15 })),
  );
  expect(alignedPatternPoints(vertices, 'vertical')).toEqual(
    vertices.map(({ y }) => ({ x: 5, y })),
  );
  const project = ({ x, y }: { x: number; y: number }) => ({ x: x * 1.15 + 3, y: y * 0.97 - 5 });
  const point = sourcePatternPoint(vertices[0]!, vertices[1]!, project)!;
  expect(project(point).x).toBeCloseTo(11, 6);
  expect(project(point).y).toBeCloseTo(14, 6);
});
