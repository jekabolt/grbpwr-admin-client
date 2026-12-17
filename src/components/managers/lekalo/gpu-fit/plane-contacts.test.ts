import { expect, it } from 'vitest';
import { planeContacts, type PlaneLayers } from './plane-contacts';

const panels = ['a', 'b', 'c'].map((id, i) => ({ id, vertexCount: 3, vertexStart: i * 3 }));
const layers: PlaneLayers = { a: ['a', 'b'], b: ['c'], normal: [1, 1, 0] };
const points = Float32Array.from(
  [
    [0, 0, 0],
    [1, -1, 0],
    [0, 0, 1],
    [1, 0, 0],
    [2, -1, 0],
    [1, 0, 1],
    [2, 0, 0],
    [3, -1, 0],
    [2, 0, 1],
  ].flatMap((p) => [...p, 1]),
);

it('accepts either orientation of a plane separating all triangles', () => {
  const inverted: PlaneLayers = { ...layers, normal: [-2, -2, 0] };
  const reversed = { ...layers, a: layers.b, b: layers.a };
  const all = [layers, inverted, reversed];
  expect(planeContacts(points, panels, all)).toEqual(all);
});

it('refuses contact or overlap on any piece of a group', () => {
  const moved = points.slice();
  moved[12] = 2;
  expect(planeContacts(moved, panels, [layers])).toEqual([]);
  moved[12] = 3;
  expect(planeContacts(moved, panels, [layers])).toEqual([]);
  const separate = { ...layers, a: ['a'] };
  expect(planeContacts(moved, panels, [layers, separate])).toEqual([separate]);
});

it('names missing information rather than filling it in', () => {
  expect(() => planeContacts(points, panels, [{ ...layers, normal: [0, 0, 0] }])).toThrow('normal');
  expect(() => planeContacts(points, panels.slice(1), [layers])).toThrow('panel a');
  expect(() => planeContacts(points.subarray(0, 30), panels, [layers])).toThrow(
    'coordinates for c',
  );
});
