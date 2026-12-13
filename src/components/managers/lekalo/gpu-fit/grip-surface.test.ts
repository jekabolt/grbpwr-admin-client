import { describe, expect, it, vi } from 'vitest';
import { gripSurface } from './grip-surface';
import { GRAB_STIFFNESS } from './vendor/cloth-gpu/src/solver.js';

describe('cloth held around a material point', () => {
  const indices = [0, 1, 2, 1, 3, 2, 4, 5, 6];
  const fabric = gripSurface(indices, [1, 1, 1, 2, 1, 1, 1]);
  const world = new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]);
  it('keeps the load at a cut edge and skips a coincident layer', () => {
    const edge = fabric.shares([0, 1, 2], [1, 0, 0]);
    expect([...edge.keys()]).toEqual([0, 1, 2]);
    expect([...edge.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(fabric.shares([1, 3, 2], [1, 0, 0]).get(3)).toBeCloseTo(2 / 5);
  });
  it('agrees across the shared edge and keeps the total spring stiffness', () => {
    const a = fabric.shares([0, 1, 2], [0, 0.25, 0.75]);
    const b = fabric.shares([2, 3, 1], [0.75, 0, 0.25]);
    expect(a).toEqual(b);
    expect([...a.values()].reduce((s, w) => s + w, 0)).toBeCloseTo(1);
  });
  it('translates all targets together without shrinking the patch', () => {
    const loaded: number[] = [];
    const solver = {
      grab: vi.fn(({ vertices, stiffness }: { vertices: number[]; stiffness?: number }) => {
        loaded.push(stiffness!);
        return vertices[0]!;
      }),
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [0, 1, 2], [0.5, 0.25, 0.25], [0.25, 0.25, 0]);
    expect(loaded).toHaveLength(4);
    expect(loaded.reduce((s, n) => s + n, 0)).toBeCloseTo(GRAB_STIFFNESS);
    hand.move([0.5, 0.25, -0.25], world, 1);
    for (let i = 0; i < 4; i++)
      expect(solver.moveGrab).toHaveBeenCalledWith(i, [
        world[3 * i]! + 0.25,
        world[3 * i + 1],
        -0.25,
      ]);
    hand.release();
    expect(solver.release).toHaveBeenCalledTimes(4);
  });
  it('bounds the spring energy per vertex even if several moves were skipped', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [0, 1, 2], [1, 0, 0], [0, 0, 0]);
    // Equal shares store a third of the original spring energy at
    // the same extension. Check the bound and the pull direction.
    hand.move([3, 4, 0], world, 0.5);
    hand.move([6, 8, 0], world, 0.5);
    const target = solver.moveGrab.mock.calls.at(-3)![1] as number[];
    expect(Math.hypot(...target) ** 2 / 3).toBeCloseTo(0.5 ** 2);
    expect(target[0]! / target[1]!).toBeCloseTo(3 / 4);
    const moved = world.map((x, i) => (i % 3 === 0 ? x + 1 : x));
    hand.move([4, 4, 0], moved, 0.5);
    expect(solver.moveGrab.mock.calls.at(-3)![1][0]).toBeCloseTo(1 + target[0]!);
  });
  it('limits the most loaded node and lets go of the load on reversal', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [1, 3, 2], [1, 0, 0], [1, 0, 0]);
    hand.move([5, 0, 0], world, 0.5);
    const heavy = solver.moveGrab.mock.calls.find(([id]) => id === 3)![1] as number[];
    expect(((heavy[0]! - 1) ** 2 * 2) / 5).toBeCloseTo(0.5 ** 2);
    // The cloth never moved. Returning the mouse should remove all load.
    solver.moveGrab.mockClear();
    hand.move([1, 0, 0], world, 0.5);
    for (let i = 0; i < 4; i++)
      expect(solver.moveGrab).toHaveBeenCalledWith(i, Array.from(world.slice(3 * i, 3 * i + 3)));
  });
  it('follows progress toward the same held point, never a blocked or sideways move', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [0, 1, 2], [0.5, 0.25, 0.25], [0.25, 0.25, 0]);
    const follow = hand.move([1.25, 0.25, 0], world, 1);
    const active = world.slice();
    active[0] = 0.5;
    expect(follow(active, 0.125)).toBe(true);
    expect(follow(active, 0.25)).toBe(false);
    expect(follow(world, 0.125)).toBe(false);
    active[0] = 0;
    active[1] = 0.5;
    expect(follow(active, 0.125)).toBe(false);
  });
  it('releases partial holds if a slot is unavailable', () => {
    const solver = {
      grab: vi.fn().mockReturnValueOnce(0).mockReturnValue(null),
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    expect(() => fabric.hold(solver, world, [0, 1, 2], [1, 0, 0], [0, 0, 0])).toThrow(
      'cannot be held',
    );
    expect(solver.release).toHaveBeenCalledExactlyOnceWith(0);
  });
});
