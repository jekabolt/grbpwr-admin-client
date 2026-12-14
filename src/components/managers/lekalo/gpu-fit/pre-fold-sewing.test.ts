import { describe, it, expect } from 'vitest';
import { closureClearance, sewingPath, stagedStitches, waitingPanels } from './pre-fold-sewing';

describe('sewing a laid garment', () => {
  it('carries a staged panel with its moving stitch frame, without stretching or changing the stored layout', () => {
    const positions = new Float32Array([
      0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0,
    ]);
    const before = positions.slice();
    const panels = [
      { id: 'loose', vertexStart: 0, vertexCount: 3 },
      { id: 'base', vertexStart: 3, vertexCount: 3 },
    ];
    const end = (i: number, j: number) => ({
      vertices: [i, i + 1, i + 2],
      weights: [0, 1, 2].map((n) => Number(n === j)),
    });
    const links = [0, 1, 2].map((k) => ({ a: end(0, k), b: end(3, k), afterOperation: 2 }));
    const staged = { stagePanelsUntilFirstSeam: ['loose'] };
    const plan = (options: typeof staged | { holdPanelsUntilFirstSeam: string[] }, tacks = links) =>
      waitingPanels({ positions, terms: new ArrayBuffer(0) }, panels, [], tacks, options)!;
    const movement = plan(staged);
    const origin = [10, 20, 30];
    const world = new Float64Array([
      10, 20, 31, 11, 20, 31, 10, 21, 31, 12, 24, 30, 12, 25, 30, 11, 24, 30,
    ]);
    const written: number[][] = [];
    const write = (offset: number, row: Float32Array) => {
      expect(offset).toBe(0);
      written.push([...row]);
    };
    movement.follow(world, origin, write);
    const check = (v: ArrayLike<number>, expected: number[]) =>
      expected.forEach((value, i) => expect(v[i]).toBeCloseTo(value));
    check(written[0]!, [2, 4, 1, 2, 2, 5, 1, 2, 1, 4, 1, 2]);
    check(world, [12, 24, 31, 12, 25, 31, 11, 24, 31]);
    expect(positions).toEqual(before);
    const queue = {
      writeBuffer: (_buffer: GPUBuffer, offset: number, row: Float32Array) => write(offset, row),
    };
    const free = movement.resume(2, queue as unknown as GPUQueue, {
      positionBuffer: {} as GPUBuffer,
      terms: {} as GPUBuffer,
      configure: () => {},
    });
    expect(free).toHaveLength(1);
    check(written[1]!, [2, 4, 1, 0, 2, 5, 1, 0, 1, 4, 1, 0]);
    movement.follow(world, origin, write);
    expect(written).toHaveLength(2);
    expect(plan({ holdPanelsUntilFirstSeam: ['loose'] }).blocks[0]!.placement).toBeUndefined();
    expect(plan(staged, [links[0]!, links[0]!, links[1]!]).blocks[0]!.placement).toBeUndefined();
    positions[3] = 1;
    expect(plan(staged).blocks[0]!.placement).toBeUndefined();
  });

  it('only waits for the first stitch on explicitly held or staged panels', () => {
    const panels = Array.from({ length: 7 }, (_, i) => ({
      id: 'piece' + i,
      vertexStart: 3 * i,
      vertexCount: 3,
    }));
    const positions = new Float32Array(4 * 22).subarray(4);
    positions[12] = 2;
    positions[4 * 9 + 3] = 1;
    const terms = new ArrayBuffer(3 * 80);
    const words = new Uint32Array(terms),
      values = new Float32Array(terms);
    for (const [o, a, b] of [
      [0, 3, 0],
      [20, 3, 9],
      [40, 6, 15],
    ] as const) {
      words.set([a, b, b + 1, b + 2, 14, 4], o);
      values[o + 9] = 500;
    }
    const pack = { positions, terms };
    const end = (i: number) => ({ vertices: [i, i + 1, i + 2], weights: [0, 0.5, 0.5] });
    const stitch = (a: number, b: number, afterOperation?: number) => ({
      a: end(a),
      b: end(b),
      afterOperation,
    });
    const links = [
      stitch(0, 3, 10),
      stitch(3, 6, 8),
      stitch(6, 9, 10),
      stitch(12, 0),
      stitch(12, 6, 8),
      stitch(0, 15, 8),
      stitch(0, 18, 8),
    ];
    const seams = [[0, 6]] as const;
    expect(waitingPanels(pack, panels, seams, links)).toBeUndefined();
    expect(() =>
      waitingPanels(pack, panels, seams, links, { stagePanelsUntilFirstSeam: ['missing'] }),
    ).toThrow('missing');
    const before = words.slice();
    const waiting = waitingPanels(pack, panels, seams, links, {
      stagePanelsUntilFirstSeam: ['piece0', 'piece1', 'piece3', 'piece4'],
      holdPanelsUntilFirstSeam: ['piece5'],
    })!;
    // 0 and 6 have a seam. 12 already has a stitch. 18 is unmarked.
    expect(waiting.blocks.map((b) => [b.id, b.operation])).toEqual([
      ['piece1', 8],
      ['piece3', 10],
      ['piece5', 8],
    ]);
    const [a, b, c] = waiting.blocks;
    expect(a!.offset).toBe(12 * Float32Array.BYTES_PER_ELEMENT);
    expect([...a!.fixed]).toEqual([2, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2]);
    expect([...a!.original]).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(b!.original[3]).toBe(1);
    expect(b!.fixed[3]).toBe(2);
    expect(c!.fixed[3]).toBe(1);
    expect([values[9], values[29], values[49]]).toEqual([0, 0, 500]);
    const writes: number[] = [];
    waiting.release(8, (field) => writes.push(field.byteOffset));
    expect([values[9], values[29]]).toEqual([500, 0]);
    waiting.release(10, (field) => writes.push(field.byteOffset));
    expect(writes).toEqual([36, 116]);
    expect(words).toEqual(before);
  });
  it('only closes explicit stitches after their own supporting seam, in order', () => {
    const terms = new ArrayBuffer(3 * 80);
    const words = new Uint32Array(terms),
      values = new Float32Array(terms);
    words.set([0, 1, 2, 3, 15, 6, 4, 5]);
    values.set([0.25, 0.25, 0.5, -0.5, 500, -0.125, -0.375], 8);
    words.set([0, 1, 3, 4, 2, 4], 20);
    values.set([0.5, 0.5, -0.5, -0.5, 700], 28);
    words.set([3, 4, 0, 0, 2, 2], 40);
    values.set([1, -1, 0, 0, 100], 48);
    const original = words.slice();
    const pack = { terms, n: 6, termCount: 3 };
    const exact = {
      a: { vertices: [2, 1, 0], weights: [0.5, 0.25, 0.25] },
      b: { vertices: [5, 3, 4], weights: [0.375, 0.5, 0.125] },
    };
    const edge = {
      a: { vertices: [0, 1, 2], weights: [0.5, 0.5, Number.EPSILON] },
      b: { vertices: [3, 4, 5], weights: [0.5, 0.5, 0] },
    };
    const seams = [
      { operation: 1, pairs: [[0, 1]] },
      { operation: 2, pairs: [[3, 4]] },
    ] as const;
    expect(stagedStitches(pack, seams, [edge, exact])).toBeUndefined();
    expect(() => stagedStitches(pack, seams, [{ ...edge, afterOperation: 3 }])).toThrow('seam');
    expect(words).toEqual(original);
    const path = stagedStitches(pack, seams, [
      { ...exact, afterOperation: 2 },
      { ...edge, afterOperation: 1 },
    ])!;
    expect([values[12], values[32], values[52]]).toEqual([0, 0, 100]);
    const world = new Float64Array(18);
    const local = new Float32Array(24);
    const start = () => path.begin(world, () => local, 0.01, 0.9, 0.01);
    world[3] = 1;
    expect(start()).toBeUndefined();
    world[3] = 0;
    for (const [operation, term] of [
      [1, 1],
      [2, 0],
    ] as const) {
      // The layer moved again between the two activations.
      const distance = operation / 8;
      for (const v of [3, 4, 5]) local[4 * v] = distance;
      expect(path.pending).toBe(operation);
      const stage = start()!;
      expect(stage.operation).toBe(operation);
      expect(start()).toBeUndefined();
      let previous = -distance;
      for (let frame = 1; frame <= stage.frames; frame++) {
        const done = path.advance((offset, row) => {
          expect(offset).toBe(4 * (20 * term + 12));
          expect(row[0]).toBe(term ? 700 : 500);
          expect(row[4]).toBeGreaterThan(previous);
          expect(row[4]! - previous).toBeLessThanOrEqual(0.02);
          previous = row[4]!;
        });
        expect(done).toBe(frame === stage.frames);
      }
      expect(previous).toBe(0);
    }
    expect(path.pending).toBeUndefined();
    expect(words).toEqual(original);
  });
  it('allows clearance only at a fastening with two supported mesh vertices', () => {
    const terms = new ArrayBuffer(4 * 80);
    const words = new Uint32Array(terms),
      values = new Float32Array(terms);
    for (let o = 0; o < 80; o += 20) {
      words.set([7, 8, 0, 0, 2, 2], o);
      values.set([-1, 1], o + 8);
    }
    words[20] = 9; // ordinary seam
    values[59] = 1; // grab
    words.set([1, 2, 4, 5, 2, 4], 60);
    values.set([0.75, 0.25, -0.5, -0.5], 68);
    const closures = [
      {
        a: { vertices: [1, 2], weights: [0.75, 0.25] },
        b: { vertices: [4, 5], weights: [0.5, 0.5] },
      },
      {
        a: { vertices: [8, 9, 10], weights: [1, 0, 0] },
        b: { vertices: [7, 11, 12], weights: [1, 0, 0] },
      },
    ];
    const pairs = [
      { outerVertex: 7, lowerTriangle: [8, 9, 10] },
      { outerVertex: 8, lowerTriangle: [7, 11, 12] },
    ];
    expect(closureClearance(terms, closures, pairs.slice(0, 1), 0.001)).toBe(0);
    const ambiguous = terms.slice(0);
    new Uint32Array(ambiguous).set([8, 7], 20);
    new Float32Array(ambiguous).set([1, -1], 28);
    expect(closureClearance(ambiguous, closures, pairs, 0.001)).toBe(0);
    expect(closureClearance(terms, closures, pairs, 0.001)).toBe(1);
    expect([13, 33, 53, 73].map((i) => values[i])).toEqual([Math.fround(0.001), 0, 0, 0]);
  });
  it('offsets an exact attachment along its supported face without changing the six weights', () => {
    const terms = new ArrayBuffer(80);
    const words = new Uint32Array(terms),
      values = new Float32Array(terms);
    words.set([1, 2, 3, 4, 15, 6, 5, 6]);
    values.set([0.25, 0.25, 0.5, -0.5, 500, -0.125, -0.375], 8);
    const ends = [
      {
        a: { vertices: [3, 2, 1], weights: [0.5, 0.25, 0.25] },
        b: { vertices: [6, 4, 5], weights: [0.375, 0.5, 0.125] },
      },
    ];
    const pairs = [{ outerVertex: 3, lowerTriangle: [4, 5, 7], side: -1 }];
    const triangles = Uint32Array.of(3, 1, 2, 4, 6, 5);
    const before = values.slice(0, 15);
    expect(closureClearance(terms, ends, [], 0.001, triangles)).toBe(0);
    expect(closureClearance(terms, ends, pairs, 0.001, triangles.subarray(0, 3))).toBe(0);
    expect(closureClearance(terms, ends, pairs, 0.001, triangles)).toBe(1);
    expect(values.slice(0, 15)).toEqual(before);
    expect(values.slice(15)).toEqual(Float32Array.of(-0.001, 4, 6, 5, 0));
  });
  it('closes exact and edge tacks with the seams and leaves other point fastenings alone', () => {
    const terms = new ArrayBuffer(3 * 80);
    const words = new Uint32Array(terms),
      values = new Float32Array(terms);
    for (const o of [0, 20]) {
      words.set([0, 1, 2, 3, 15, 6, 4, 5], o);
      values.set([0.25, 0.25, 0.5, -0.5, 500, -0.125, -0.375], o + 8);
    }
    values.set([0.5, 0.25, 0.25], 28);
    words.set([0, 1, 3, 4, 2, 4], 40);
    values.set([0.5, 0.5, -0.5, -0.5], 48);
    const tacks = [
      {
        a: { vertices: [2, 1, 0], weights: [0.5, 0.25, 0.25] },
        b: { vertices: [5, 3, 4], weights: [0.375, 0.5, 0.125] },
      },
      {
        a: { vertices: [0, 1, 2], weights: [0.5, 0.5, 0] },
        b: { vertices: [3, 4, 5], weights: [0.5, 0.5, 0] },
      },
    ];
    const positions = new Float32Array(24);
    for (const v of [3, 4, 5]) positions[4 * v + 1] = 0.125;
    const plan = sewingPath({ n: 6, termCount: 3, terms, positions }, 0.01, [], true, tacks)!;
    const first = plan.at(0).buffer;
    expect([first[1], first[21], first[41]]).toEqual([-0.125, 0, -0.125]);
    expect(plan.at(plan.frames).buffer).toEqual(values.slice(16, 59));
  });
  it('only counts movable ends toward the motion budget for a seam', () => {
    const terms = new ArrayBuffer(80);
    new Uint32Array(terms).set([0, 1, 0, 0, 2, 2]);
    new Float32Array(terms).set([1, -1], 8);
    const positions = Float32Array.of(0, 0, 0, 0, 1, 0, 0, 0);
    const plan = () => sewingPath({ n: 2, termCount: 1, terms, positions }, 0.01, [[0, 1]], true)!;
    const free = plan();
    expect(free.frames).toBe(75);
    expect(free.at(free.frames).buffer[0]).toBe(0);
    positions[3] = 1;
    expect(plan().frames).toBe(150);
    positions[3] = 0;
    positions[7] = 1;
    expect(plan().frames).toBe(150);
  });
  it('starts on the placed cloth and closes the exact seam within the per-frame motion bound', () => {
    const terms = new ArrayBuffer(3 * 80),
      w = new Uint32Array(terms),
      f = new Float32Array(terms);
    w.set([0, 1, 0, 0, 2, 2]);
    f.set([1, -1], 8);
    w.set([0, 1, 2, 0, 2, 3], 40);
    f.set([1, -0.5, -0.5], 48);
    const p = {
      termCount: 3,
      n: 3,
      terms,
      positions: new Float32Array([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]),
    };
    expect(sewingPath(p, 0.01, [])).toBeUndefined();
    const seam = sewingPath(p, 0.01, [[1, 0]])!;
    expect(seam.at(0).buffer).toHaveLength(3);
    const path = sewingPath(p, 0.01)!;
    expect(path.at(0).buffer[1]).toBe(-1);
    expect(path.at(0).buffer[40]).toBe(-0.5);
    let y = -1;
    for (let frame = 1; frame <= path.frames; frame++) {
      const next = path.at(frame).buffer[1]!;
      expect(next).toBeGreaterThanOrEqual(y);
      expect(next - y).toBeLessThanOrEqual(0.010001);
      y = next;
    }
    expect(y).toBe(0);
    expect(path.at(path.frames).buffer).toEqual(f.slice(16, 59));
  });
});
