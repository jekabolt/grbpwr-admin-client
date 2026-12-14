import { describe, expect, it, vi } from 'vitest';
import { gripSurface } from './grip-surface';
import { ClothSolver, GRAB_STIFFNESS } from './vendor/cloth-gpu/src/solver.js';

describe('cloth held around a material point', () => {
  const indices = [0, 1, 2, 1, 3, 2, 4, 5, 6];
  const fabric = gripSurface(indices, [1, 1, 1, 2, 1, 1, 1]);
  const world = new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]);
  it('drops all damping terms without starting a second quiet window', () => {
    const wake = vi.fn();
    const writeBuffer = vi.fn();
    const solver = (id: number) => ({
      device: { queue: { writeBuffer } },
      pack: { ranges: new Uint32Array(4) },
      grabs: new Map([[id, { vertices: [0] }]]),
      wake,
    });
    const first = solver(0);
    ClothSolver.prototype.release.call(first, 0, { endDamping: true });
    expect(first.grabs.size).toBe(0);
    expect(writeBuffer).toHaveBeenCalledTimes(1);
    expect(wake).not.toHaveBeenCalled();
    const second = solver(1);
    ClothSolver.prototype.release.call(second, 1);
    expect(second.grabs.size).toBe(0);
    expect(writeBuffer).toHaveBeenCalledTimes(2);
    expect(wake).toHaveBeenCalledOnce();
  });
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
  it('transfers only the covered fraction of a closing point on a refined outer ring', () => {
    const strip = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
    const xy = [0, 0, 1, 0, 0, 1, 1, 1, 0, 2, 1, 2];
    const a = { vertices: [2, 3, 4], weights: [0, 1, 0] };
    const b = { vertices: [6, 7, 8], weights: [1, 0, 0] };
    const hand = gripSurface([...strip, 6, 7, 8], new Float32Array(9).fill(1), [{ a, b }], {
      uv: [...xy, 0, 0, 1, 0, 0, 1],
      panels: [
        { id: 'a', vertexStart: 0, vertexCount: 6 },
        { id: 'b', vertexStart: 6, vertexCount: 3 },
      ],
      source: { a: 4, b: 3 },
    });
    const held = hand.shares([0, 1, 2], [1, 0, 0]);
    // The fractional outer ring includes the fastening at 3. Its mate
    // receives the same fraction as this corner, with equal masses.
    expect(held.get(6)).toBeCloseTo((held.get(0)! * 3) / 5);
    expect(held.get(6)).toBeCloseTo(held.get(3)!);
    expect(held.has(5)).toBe(false);
    expect([...held.values()].reduce((s, w) => s + w, 0)).toBeCloseTo(1);
    expect(hand.capacity).toBeGreaterThanOrEqual(held.size);
  });
  it('uses the measured area near the grip before the average density ratio', () => {
    const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
    const hand = gripSurface(indices, [1, 2, 3, 3, 2, 1], [], {
      uv: [0, 0, 1, 0, 0, 1, 1, 1, 0, 2, 1, 2],
      panels: [{ id: 'a', vertexStart: 0, vertexCount: 6 }],
      source: { a: 4 },
      originalAreaM2: [2, 0, 0, 0, 0, 1],
    });
    const grip = hand.shares([0, 1, 2], [1, 0, 0]);
    expect(grip.size).toBe(6);
    expect(grip.get(5)).toBeCloseTo(1 / 12);
    expect(hand.shares([3, 5, 4], [0, 1, 0]).size).toBe(3);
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
  it('samples a joint across the pressure boundary once, in any corner order', () => {
    const b = { vertices: [4, 5, 6], weights: [1, 0, 0] };
    const c = { vertices: [7, 8, 9], weights: [1, 0, 0] };
    const uv = [0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    const mesh = [...indices, 7, 8, 9];
    const sample = (vertices: number[], weights: number[]) =>
      gripSurface(
        mesh,
        new Float64Array(10).fill(1),
        [
          { a: { vertices, weights }, b },
          { a: b, b: c },
        ],
        { uv, panels: [] },
      ).shares([0, 1, 2], [1, 0, 0]);
    const partial = sample([3, 1, 2], [0.25, 0.375, 0.375]);
    expect(partial).toEqual(sample([1, 2, 3], [0.375, 0.375, 0.25]));
    // Pressure is 1 at vertices 1 and 2, tapering to 0 at vertex 3.
    expect(partial.get(4)).toBeCloseTo(partial.get(0)! * 0.75);
    // The point (0.75, 0.75) on the same triangle lies beyond the
    // farthest held vertex, one unit from this grip at (0, 0).
    expect(sample([3, 1, 2], [0.5, 0.25, 0.25]).has(4)).toBe(false);
    expect(partial.has(7)).toBe(false);
    expect([...partial.values()].reduce((s, w) => s + w, 0)).toBeCloseTo(1);
    expect(sample([3, 1, 2], [1, 0, 0]).has(4)).toBe(false);
    expect(sample([3, 1, 2], [0, 1, 0]).get(4)).toBeCloseTo(1 / 6);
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
  it('resets resistance to each live point without carrying a pull across frames', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [0, 1, 2], [0.5, 0.25, 0.25], [0.25, 0.25, 0]);
    hand.move([1, 1, 1], world, 1);
    for (const t of [1, 2]) {
      const pose = world.map((x, i) => x + t * (i + 1));
      solver.moveGrab.mockClear();
      hand.damp(pose);
      expect(solver.moveGrab).toHaveBeenCalledTimes(4);
      for (let i = 0; i < 4; i++)
        expect(solver.moveGrab).toHaveBeenCalledWith(
          i,
          Array.from(pose.subarray(3 * i, 3 * i + 3)),
        );
    }
    hand.endDamping();
    for (let i = 0; i < 4; i++)
      expect(solver.release).toHaveBeenCalledWith(i, { endDamping: true });
    expect(solver.release).toHaveBeenCalledTimes(4);
  });
  it('bounds the total translation energy even if several moves were skipped', () => {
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
    expect(Math.hypot(...target) ** 2).toBeCloseTo(0.5 ** 2);
    expect(target[0]! / target[1]!).toBeCloseTo(3 / 4);
    const moved = world.map((x, i) => (i % 3 === 0 ? x + 1 : x));
    hand.move([4, 4, 0], moved, 0.5);
    expect(solver.moveGrab.mock.calls.at(-3)![1][0]).toBeCloseTo(1 + target[0]!);
  });
  it('integrates pressure across a shared edge but never across coincident fabric', () => {
    const grip = gripSurface(indices, [1, 2, 2, 1, 1, 1, 1], [], {
      uv: [0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1],
      panels: [
        { id: 'a', vertexStart: 0, vertexCount: 4 },
        { id: 'b', vertexStart: 4, vertexCount: 3 },
      ],
    });
    const load = new Map<number, number>();
    const solver = {
      grab: ({
        vertices,
        stiffness = GRAB_STIFFNESS,
      }: {
        vertices: number[];
        stiffness?: number;
      }) => {
        load.set(vertices[0]!, stiffness / GRAB_STIFFNESS);
        return vertices[0]!;
      },
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    grip.hold(solver, world, [0, 1, 2], [1, 0, 0], [0, 0, 0]);
    // The fourth vertex receives a quarter of the contribution of
    // corners 1 and 2 on the second triangle, each of weight 1/5.
    expect(load.size).toBe(4);
    expect(load.size).toBeLessThanOrEqual(grip.capacity);
    expect(load.get(3)).toBeCloseTo(0.1);
    expect(load.get(0)).toBeCloseTo(0.2);
    expect(load.get(1)).toBeCloseTo(0.35);
    expect(load.get(2)).toBeCloseTo(0.35);
    expect([...load.values()].reduce((s, f) => s + f, 0)).toBeCloseTo(1);
  });
  it('keeps the original spring energy bound after subdivision', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const grip = gripSurface(indices, [1, 1, 1, 2, 1, 1, 1], [], {
      uv: [0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1],
      panels: [{ id: 'a', vertexStart: 0, vertexCount: 4 }],
      source: { a: 3 },
      originalAreaM2: [1],
    });
    const hand = grip.hold(solver, world, [0, 1, 2], [1, 0, 0], [0, 0, 0]);
    const follow = hand.move([5, 0, 0], world, 1);
    expect(solver.moveGrab.mock.calls[0]![1][0]).toBeCloseTo(1);
    // With one fifth of the requested extension the progress
    // threshold is 0.02. No cap applies on approaching the target.
    const moved = world.slice();
    moved[0] = 0.021;
    expect(follow(moved, 0.1)).toBe(true);
    moved[0] = 0.019;
    expect(follow(moved, 0.1)).toBe(false);
    moved[0] = -0.021;
    expect(follow(moved, 0.1)).toBe(false);
    const near = hand.move([1, 0, 0], world, 1);
    moved[0] = 0.09;
    expect(near(moved, 0.1)).toBe(false);
    moved[0] = 1;
    expect(near(moved, 0.1)).toBe(false);
  });
  it('keeps total spring energy independent of the number of layers', () => {
    const a = { vertices: [0, 1, 2], weights: [1, 0, 0] };
    const b = { vertices: [4, 5, 6], weights: [1, 0, 0] };
    const pattern = {
      uv: [0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1],
      panels: [
        { id: 'a', vertexStart: 0, vertexCount: 4 },
        { id: 'b', vertexStart: 4, vertexCount: 3 },
      ],
    };
    const distance = (end: typeof a, closed: boolean) => {
      const grip = gripSurface(indices, [1, 1, 1, 1, 2, 2, 2], closed ? [{ a, b }] : [], pattern);
      const solver = {
        grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
        moveGrab: vi.fn(),
        release: vi.fn(),
      };
      const hand = grip.hold(solver, world, end.vertices, end.weights, [0, 0, 0]);
      hand.move([5, 0, 0], world, 1);
      return solver.moveGrab.mock.calls[0]![1][0];
    };
    expect(distance(a, true)).toBeCloseTo(1);
    expect(distance(b, true)).toBeCloseTo(1);
    expect(distance(a, false)).toBeCloseTo(1);
    expect(distance(b, false)).toBeCloseTo(1);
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
    expect((heavy[0]! - 1) ** 2).toBeCloseTo(0.5 ** 2);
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
  it('allows sustained slow progress until the quiet window or a blocked step', () => {
    const solver = {
      grab: ({ vertices }: { vertices: number[] }) => vertices[0]!,
      moveGrab: vi.fn(),
      release: vi.fn(),
    };
    const hand = fabric.hold(solver, world, [0, 1, 2], [1, 0, 0], [0, 0, 0]);
    const point = (x: number) => world.map((p, i) => (i % 3 ? p : p + x));
    const step = (x: number, after: number, target = 1) =>
      hand.move([target, 0, 0], point(x), 2)(point(after), 0.1, 3);
    expect(step(0, 0.01)).toBe(true);
    expect(step(0.01, 0.02)).toBe(true);
    expect(step(0.02, 0.03)).toBe(false);
    expect(step(0.03, 0.04, 2)).toBe(true);
    expect(step(0.04, 0.05, 2)).toBe(true);
    expect(step(0.05, 0.2, 2)).toBe(true);
    expect(step(0.2, 0.21, 2)).toBe(true);
    expect(step(0.21, 0.21, 2)).toBe(false);
    expect(step(0.21, 0.2, 2)).toBe(false);
    expect(step(0.2, 0.21, 0.25)).toBe(false);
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
