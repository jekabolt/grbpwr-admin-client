import { expect, it } from 'vitest';
import { bodyClearance, displayLiftWeight, nearestBodyVertex } from './display-clearance';

it('keeps the existing offset near the body and fades it out inside the reliable search radius', () => {
  expect(displayLiftWeight(0.005)).toBe(1);
  expect(displayLiftWeight(0.02)).toBeCloseTo(0.5);
  expect(displayLiftWeight(0.03)).toBe(0);
  expect(displayLiftWeight(0.04)).toBe(0);
});

it('preserves the physical order of overlapping cuts straddling a search cell', () => {
  const nearest = nearestBodyVertex({ vertices: [[0, 0, 0.028]] });
  const inner = 0.059;
  const outer = 0.061;
  expect(nearest(0, 0, inner)).toBeDefined();
  expect(nearest(0, 0, outer)).toBeUndefined();
  expect(inner + 0.003).toBeGreaterThan(outer);
  expect(inner + 0.003 * displayLiftWeight(inner - 0.028)).toBeLessThan(outer);
});

it('searches only the original neighbourhood, including all 26 surrounding cells', () => {
  for (const x of [-1, 0, 1]) {
    for (const y of [-1, 0, 1]) {
      for (const z of [-1, 0, 1]) {
        const point = [x * 0.03, y * 0.03, z * 0.03] as const;
        const nearest = nearestBodyVertex({ vertices: [point] });
        expect(nearest(0, 0, 0)).toBe(point);
      }
    }
  }
  expect(nearestBodyVertex({ vertices: [[0.06, 0, 0]] })(0.0299, 0, 0)).toBeUndefined();
  expect(nearestBodyVertex({ vertices: [] })(0, 0, 0)).toBeUndefined();
});

it('keeps the first cell for equal distances, then the first point in that cell', () => {
  const vertices = [
    [0.01, 0, 0],
    [0, -0.01, 0],
    [-0.01, 0, 0],
  ] as const;
  expect(nearestBodyVertex({ vertices })(0, 0, 0)).toBe(vertices[2]);
  const same = [
    [0.01, 0, 0],
    [0, 0, 0.01],
  ] as const;
  expect(nearestBodyVertex({ vertices: same })(0, 0, 0)).toBe(same[0]);
});

it('reuses the candidates but measures again when cloth moves within a cell', () => {
  const vertices = [
    [-0.032, 0, 0],
    [-0.021, 0, 0],
    [0.001, 0, 0],
  ] as const;
  const nearest = nearestBodyVertex({ vertices });
  expect(nearest(-0.029, 0, 0)).toBe(vertices[0]);
  expect(nearest(-0.016, 0, 0)).toBe(vertices[1]);
  expect(nearest(-0.001, 0, 0)).toBe(vertices[2]);
  expect(nearest(-0.029, 0, 0)).toBe(vertices[0]);
});

it('preserves the clearance at a sewn corner on negative and distant grid cells', () => {
  for (const x of [-4096, -1, 0, 4096]) {
    const clearance = bodyClearance({
      vertices: [
        [x, 0, 1.125],
        [x + 1, 0, 1.125],
        [x, 1, 1.125],
      ],
      triangles: [[0, 1, 2]],
    });
    const normals = Float32Array.of(0, 0, 1, 0, 0, -1, 0, 0, 1, 0, 0, -1);
    const positions = Float32Array.of(x, 0, 1, x + 1, 0, 1, x, 1, 1, x, 0, 1);
    const before = positions.slice();
    const pairs = [{ pairs: [[0, 3]] }] as const;
    expect(clearance(positions, [[0, 1, 2]], normals, pairs)).toEqual(
      Float32Array.of(0.125, -0.125, 0.125, -0.125),
    );
    expect(positions).toEqual(before);
    for (let i = 2; i < positions.length; i += 3) positions[i] = 1.25;
    expect(clearance(positions, [[0, 1, 2]], normals, pairs)).toBeUndefined();
  }
});

it('uses the first body normal for coincident surfaces with opposite winding', () => {
  const vertices = [
    [0, 0, 1.125],
    [1, 0, 1.125],
    [0, 1, 1.125],
  ] as const;
  const clearance = bodyClearance({
    vertices: [...vertices, ...vertices],
    triangles: [
      [0, 2, 1],
      [3, 4, 5],
    ],
  });
  const normals = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1);
  const positions = Float32Array.of(0, 0, 1, 1, 0, 1, 0, 1, 1);
  expect(clearance(positions, [[0, 1, 2]], normals, [])).toBeUndefined();
});

it('ignores a grazing ray even when another panel has much longer edges', () => {
  const clearance = bodyClearance({
    vertices: [
      [0, 0, 0.001],
      [1, 0, 0.001],
      [0, 1, 0.001],
    ],
    triangles: [[0, 1, 2]],
  });
  const points = Float32Array.of(0, 0, 0, 0.02, 0, 0, 0, 0.02, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0);
  const faces = [
    [0, 1, 2],
    [3, 4, 5],
  ];
  const normals = Float32Array.of(
    1,
    0,
    0,
    Math.sqrt(0.99),
    0,
    0.1,
    0,
    0,
    1,
    0,
    0,
    1,
    0,
    0,
    1,
    0,
    0,
    1,
  );
  // One corner is tangent, one would travel half the local edge, the third needs only 1 mm.
  expect(clearance(points, faces, normals, [])).toEqual(Float32Array.of(0, 0, 0.001, 0, 0, 0));
});

it('does not pull a corner back through the nearer body surface', () => {
  const clearance = bodyClearance({
    vertices: [
      [0, 0, 0.001],
      [1, 0, 0.001],
      [0, 1, 0.001],
    ],
    triangles: [[0, 1, 2]],
  });
  const points = Float32Array.of(0, 0, 0, 0.02, 0, 0, 0, 0.02, 0);
  const normals = Float32Array.of(0, 0, 1, 0, 0, -1, 0, 0, 1);
  const sides = Float32Array.of(-1, -1, 1);
  expect(clearance(points, [[0, 1, 2]], normals, [], sides)).toEqual(
    Float32Array.of(0, -0.001, 0.001),
  );
});
