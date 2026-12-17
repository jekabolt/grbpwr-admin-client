import { expect, it } from 'vitest';
import { subdivisionPose } from './subdivision-pose';

const vertex = (x: number, y: number) => ({ flat: [x, y] as const, world: [x, y, 0] as const });
const corners = [vertex(0, 0), vertex(1, 0), vertex(1, 1), vertex(0, 1)];
const panel = (id: string, vertexStart: number, vertexCount: number) => ({
  id,
  vertexStart,
  vertexCount,
});
const parent = {
  seams: [],
  panels: [panel('a', 0, 4), panel('b', 4, 4)],
  vertices: [...corners, ...corners],
  triangles: [
    [0, 1, 2],
    [0, 2, 3],
    [4, 5, 6],
    [4, 6, 7],
  ],
};
const fine = {
  seams: [],
  panels: [panel('a', 0, 7), panel('b', 7, 5)],
  vertices: [
    ...corners,
    vertex(0.5, 0.5),
    vertex(0.25, 0.5),
    vertex(0.5, 0.25),
    ...corners,
    vertex(0.25, 0.5),
  ],
};

it('carries folded triangles and superposed material charts separately on every frame', () => {
  const carry = subdivisionPose(parent, fine);
  const old = Float64Array.of(
    0,
    0,
    0,
    1,
    0,
    0,
    1,
    1,
    0,
    0,
    1,
    1,
    0,
    0,
    2,
    1,
    0,
    2,
    1,
    1,
    2,
    0,
    1,
    2,
  );
  const first = carry(old);
  expect([...first.slice(12, 21)]).toEqual([0.5, 0.5, 0, 0.25, 0.5, 0.25, 0.5, 0.25, 0]);
  expect([...first.slice(21, 33)]).toEqual([...old.slice(12)]);
  expect([...first.slice(33)]).toEqual([0.25, 0.5, 2]);
  old[11] = 3;
  expect(carry(old)[17]).toBe(0.75);
  expect(old[11]).toBe(3);
});

it('refuses an edited or missing parent point instead of snapping to a nearby corner', () => {
  expect(() =>
    subdivisionPose(parent, { ...fine, vertices: [vertex(0, 2), ...fine.vertices.slice(1)] }),
  ).toThrow('Moved parent vertex');
  expect(() =>
    subdivisionPose(parent, { ...fine, vertices: [...fine.vertices.slice(0, -1), vertex(2, 2)] }),
  ).toThrow('material triangle');
  expect(() => subdivisionPose(parent, { ...fine, panels: fine.panels.slice(1) })).toThrow('panel');
  expect(() => subdivisionPose(parent, fine)(new Float64Array(0))).toThrow('positions');
});
