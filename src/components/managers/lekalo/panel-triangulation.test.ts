import { describe, expect, it } from 'vitest';
import cdt2d, { type Cdt2dPoint, type Cdt2dEdge } from 'cdt2d';
import inSphere from 'robust-in-sphere';
import { shouldFlip, triangulatePanel } from './panel-triangulation';

const ring = (count: number, offset = 0): Cdt2dEdge[] =>
  Array.from({ length: count }, (_, i) => [offset + i, offset + ((i + 1) % count)]);
function compare(points: Cdt2dPoint[], edges: Cdt2dEdge[]) {
  for (const exterior of [false, true]) {
    const expected = cdt2d(points, edges, { delaunay: true, interior: true, exterior });
    expect(triangulatePanel(points, edges, { exterior })).toEqual(expected);
  }
}

describe('panel triangulation', () => {
  it('keeps the original winding and ordering on holes, reversed edges and fold stations', () => {
    const points: Cdt2dPoint[] = [
      [0, 0],
      [4, 0],
      [8, 0],
      [8, 8],
      [4, 8],
      [0, 8],
      [1, 1],
      [1, 3],
      [3, 3],
      [3, 1],
      [6, 2],
      [6, 6],
    ];
    const edges: Cdt2dEdge[] = [...ring(6), ...ring(4, 6), [4, 1], [11, 10]];
    compare(points, edges);
    compare(points, edges.map(([a, b]) => [b, a]).reverse() as Cdt2dEdge[]);
  });
  it('handles empty charts, collinear samples and a regular grid with exact ties', () => {
    compare([], []);
    compare(
      [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ],
      [],
    );
    compare(
      Array.from({ length: 81 }, (_, i) => [i % 9, Math.floor(i / 9)]),
      [],
    );
  });
  it('does not drop the exact near-circle and near-collinear decisions', () => {
    let seed = 9031;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    let differing = 0;
    for (let i = 0; i < 2000; i++) {
      const radius = 10 ** (Math.floor(random() * 12) - 5);
      const x = random() * radius,
        y = -random() * radius;
      const at = (theta: number): Cdt2dPoint => [
        x + radius * Math.cos(theta),
        y + radius * Math.sin(theta),
      ];
      const a = at(0),
        b = at(0.5),
        c = at(2);
      const fourth: Cdt2dPoint[] = [
        a,
        at(random() * 6),
        [x + radius * (1 + (random() - 0.5) * 1e-12), y],
        [x, y],
      ];
      for (const d of fourth)
        if (shouldFlip(a, b, c, d) !== inSphere[4](a, b, c, d) < 0) differing++;
      const e: Cdt2dPoint = [x, y],
        f: Cdt2dPoint = [x + radius, y + 1e-12];
      if (shouldFlip(e, a, f, b) !== inSphere[4](e, a, f, b) < 0) differing++;
    }
    expect(differing).toBe(0);
  });
  it('preserves ordered triangles in a sequence of small edits to a curved cut', () => {
    const samples = 52;
    const points: Cdt2dPoint[] = Array.from({ length: samples }, (_, i) => {
      const theta = (2 * Math.PI * i) / samples;
      return [220 * Math.cos(theta) - 115, 335 * Math.sin(theta) + 80];
    });
    for (let x = -3; x <= 3; x++)
      for (let y = -4; y <= 4; y++) points.push([x * 42 - 115, y * 55 + 80]);
    for (let i = 0; i < 6; i++) {
      points[(i * 19) % samples]![1] += 0.001;
      compare(points, ring(samples));
    }
  });
});
