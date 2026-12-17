import { expect, it } from 'vitest';
import { planAssemblyWeld, renderAssemblyWeld, type ChartVertex } from './net-assembly-weld';

it('carries seam movement through narrow display faces without moving distant cloth', () => {
  const panel = (panelId: string): ChartVertex[] =>
    [0, 0.0001, 0.04].flatMap((x) => [0, 0.014].map((y) => ({ panelId, flat: [x, y] })));
  const vertices = [...panel('shell'), ...panel('facing')];
  const triangles = [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5];
  const plan = planAssemblyWeld(
    vertices,
    Uint32Array.from([...triangles, ...triangles.map((index) => index + 6)]),
    vertices,
    [
      {
        id: 'neckline',
        operation: 10,
        kind: 'assembly',
        pairs: [
          [0, 6],
          [1, 7],
        ],
      },
    ],
  );
  const world = vertices.flatMap(({ flat: [x, y], panelId }) => [
    x,
    y,
    panelId === 'shell' ? 0 : 0.006,
  ]);
  const draping = renderAssemblyWeld(plan, world, { phase: 'native', activeThroughOperation: 10 });
  const result = renderAssemblyWeld(plan, world, { phase: 'done' });
  const z = (vertex: number) => result.positions[vertex * 3 + 2];
  expect(result.samePanelConflictGroups).toBe(0);
  expect(z(0)).toBeCloseTo(0.003, 8);
  expect(z(6)).toBe(z(0));
  expect(draping.positions[2 * 3 + 2]).toBe(0);
  expect(Math.abs(z(2)! - z(0)!)).toBeLessThan(0.00005);
  expect(Math.abs(z(8)! - z(6)!)).toBeLessThan(0.00005);
  expect(z(4)).toBe(0);
  expect(z(10)).toBeCloseTo(0.006, 8);

  const moved = world.map((value, i) => (i >= 18 && i % 3 === 2 ? value + 0.02 : value));
  const frozen = renderAssemblyWeld(
    plan,
    moved,
    { phase: 'done' },
    new Map([['shell', result.positions]]),
  );
  expect(frozen.positions.slice(0, 18)).toEqual(result.positions.slice(0, 18));
  expect(frozen.positions[6 * 3 + 2]).toBe(z(0));
  expect(frozen.positions[10 * 3 + 2]).toBeCloseTo(0.026, 8);
  const released = renderAssemblyWeld(plan, moved, { phase: 'done' });
  expect(released.positions[0 * 3 + 2]).toBeCloseTo(0.013, 8);
});
