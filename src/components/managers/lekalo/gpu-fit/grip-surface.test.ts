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
  it('preserves the area held on a refined piece and leaves other pieces alone', () => {
    const strip = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
    const xy = [0, 0, 1, 0, 0, 1, 1, 1, 0, 2, 1, 2];
    const areas = [1, 2, 3, 3, 2, 1];
    const panels = [
      { id: 'a', vertexStart: 0, vertexCount: 6 },
      { id: 'b', vertexStart: 6, vertexCount: 6 },
    ];
    const a = { vertices: [0, 1, 2], weights: [1, 0, 0] };
    const b = { vertices: [6, 7, 8], weights: [1, 0, 0] };
    const mesh = (count: number, closed = false) =>
      gripSurface(
        [...strip, ...strip.map((v) => v + 6)],
        [...areas, ...areas],
        closed ? [{ a, b }] : [],
        { uv: [...xy, ...xy], panels, source: { a: count, b: 6 } },
      );
    const grip = mesh(4);
    const held = grip.shares(a.vertices, a.weights);
    // Area of the first ring is 6. Refining 4 to 6 vertices needs
    // 3 more units, so take 3/5 of the next ring, of area 3 + 2.
    expect([...held.keys()]).toEqual([0, 1, 2, 3, 4]);
    expect(held.get(0)).toBeCloseTo(1 / 9);
    expect(held.get(3)).toBeCloseTo((3 * 3) / 5 / 9);
    expect(held.get(4)).toBeCloseTo((2 * 3) / 5 / 9);
    expect([...held.values()].reduce((s, w) => s + w, 0)).toBeCloseTo(1);
    expect([...grip.shares(b.vertices, b.weights).keys()]).toEqual([6, 7, 8]);
    expect(mesh(3).shares(a.vertices, a.weights).get(5)).toBeCloseTo(1 / 12);
    const closed = mesh(4, true);
    expect(closed.shares(a.vertices, a.weights)).toEqual(closed.shares(b.vertices, b.weights));
    expect(closed.capacity).toBeGreaterThanOrEqual(closed.shares(a.vertices, a.weights).size);
  });
  it('moves both sides of a closed attachment, without leaking to a nearby free ply', () => {
    const cap = { vertices: [0, 1, 2], weights: [1, 0, 0] };
    const eye = { vertices: [4, 5, 6], weights: [1, 0, 0] };
    const held = gripSurface([...indices, 7, 8, 9], new Float32Array(10).fill(1), [
      { a: cap, b: eye },
    ]);
    const front = held.shares(cap.vertices, cap.weights);
    const back = held.shares(eye.vertices, eye.weights);
    expect(front).toEqual(back);
    expect(front.size).toBe(6);
    for (const w of front.values()) expect(w).toBeCloseTo(1 / 6);
    expect(held.shares([1, 3, 2], [0, 1, 0]).has(4)).toBe(false);
    expect(held.capacity).toBeGreaterThanOrEqual(front.size);
  });
  it('ignores a shared corner of a distant fastening and stops at the first closed joint', () => {
    const cap = { vertices: [1, 3, 2], weights: [0.25, 0.75, 0] };
    const eye = { vertices: [4, 5, 6], weights: [0.5, 0.25, 0.25] };
    const far = { vertices: [7, 8, 9], weights: [1, 0, 0] };
    const grip = gripSurface([...indices, 7, 8, 9], new Float32Array(10).fill(1), [
      { a: cap, b: eye },
      { a: eye, b: far },
    ]);
    // The corner at 0 covers only vertex 1 of the first end (1/4).
    const partial = grip.shares([0, 1, 2], [1, 0, 0]);
    expect(partial.has(4)).toBe(false);
    const complete = grip.shares([1, 3, 2], [1, 0, 0]);
    expect(complete.get(4)).toBeCloseTo(complete.get(1)!);
    expect(complete.has(7)).toBe(false);
    expect(partial.has(7)).toBe(false);
    expect([...partial.values()].reduce((s, w) => s + w, 0)).toBeCloseTo(1);
    const a = grip.shares([0, 1, 2], [0, 0.25, 0.75]);
    const b = grip.shares([2, 3, 1], [0.75, 0, 0.25]);
    expect(a).toEqual(b);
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
