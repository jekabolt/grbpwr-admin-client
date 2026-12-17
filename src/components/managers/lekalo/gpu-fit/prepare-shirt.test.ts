import { expect, it } from 'vitest';
import { lapFronts } from './lap-fronts';
import { SELF_GAP } from './gpu-fit-shared';
import {
  closurePanels,
  contactPressure,
  prepareShirt,
  crossedEdges,
  crossedMargins,
  crossedPlies,
  hingeSupports,
  supportCrossings,
} from './prepare-shirt';
import { selfTopology } from './vendor/cloth-gpu/src/solver.js';
import { placketPairsFromPattern, withLayerPairs } from './vendor/cloth-gpu/src/package.js';

const panels = ['one', 'two', 'three', 'four'].map((id, i) => ({
  id,
  vertexStart: i * 3,
  vertexCount: 3,
}));
it('uses the sewn point, independent of the order of its triangle corners', () => {
  function seat(order: number[], weights: number[]) {
    const points = [
      [0, 0],
      [0.02, 0],
      [0, 0.02],
    ];
    const p = new Float32Array([
      ...[0, 0.0005].flatMap((z) => points.flatMap((xy) => [...xy, z, 0])),
      0,
      0,
      -0.1,
      0,
    ]);
    const result = lapFronts(
      p,
      [0, 0, 0],
      {
        vertices: Array.from({ length: 7 }, () => ({ flat: [] })),
        panels: panels.slice(0, 2),
        triangles: [
          [0, 1, 2],
          [3, 4, 5],
        ],
        closures: [
          {
            id: 'closed',
            a: { vertices: order, weights },
            b: { vertices: order.map((v) => v + 3), weights },
          },
        ],
      },
      { top: 'two', other: 'one' },
      { gap: 0.0015 },
    );
    return { result, p };
  }
  const corner = seat([2, 0, 1], [1, 0, 0]);
  expect(corner.result.lifted).toBeGreaterThan(0);
  expect(seat([0, 1, 2], [0, 0, 1])).toEqual(corner);
  expect(seat([0, 1, 2], [0.25, 0.25, 0.5])).toEqual(corner);
  expect(seat([2, 0, 1], [0, 1, 0]).result.lifted).toBe(0);
});

const closures = [
  { button: 'one', hole: 'two' },
  { button: 'three', hole: 'four' },
];
const fastenings = closurePanels(closures, [
  { over: 'two', under: 'one', by: 'closure', source: 'set' },
  { over: 'one', under: 'three', by: 'sewn-layers', source: 'set' },
  { over: 'three', under: 'four', by: 'closure', source: 'set' },
]);

it('preserves total layer stiffness through nonuniform refinement', () => {
  const total = (masses: number[], sourceVertices: number) => {
    const { stiffness, massRef } = contactPressure(masses, { sourceVertices });
    return masses.reduce((sum, m) => sum + (stiffness * m) / massRef, 0);
  };
  expect(total([1, 1], 2)).toBe(total([1, 0.25, 0.25, 0.5], 2));
  expect(contactPressure([1, 2], { layerReferenceMassKg: 4 }).massRef).toBe(4);
  expect(() => contactPressure(undefined)).toThrow('cloth mass');
  expect(() => contactPressure([1, -0.5])).toThrow('cloth mass');
  expect(() => contactPressure([1], { sourceVertices: 0 })).toThrow('source vertex');
  expect(() => contactPressure([0, 0])).toThrow('cloth mass');
});

function pack() {
  const n = 12;
  const terms = new ArrayBuffer(3 * 80),
    words = new Uint32Array(terms),
    data = new Float32Array(terms);
  const end = (v: number) => ({ vertices: [v], weights: [1] });
  const links = [0, 1, 6].map((v, i) => {
    words.set([v, v + 3, 0, 0, 2, 2], 20 * i);
    data[20 * i + 12] = i + 1;
    return { a: end(v), b: end(v + 3) };
  });
  return {
    panels,
    n,
    masses: new Float32Array(n).fill(1),
    terms,
    termCount: links.length,
    manifest: { closures: links },
    positions: new Float32Array(panels.flatMap(() => [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1])),
    uv: new Float32Array(panels.flatMap(() => [0, 0, 1, 0, 0, 1])),
    indices: Uint32Array.from({ length: n }, (_, i) => i),
    incident: new Uint32Array(),
    ranges: new Uint32Array(n * 4),
  };
}

it('writes the same total strength to GPU contacts when a vertex is split', () => {
  const packed = (weight: number[]) => {
    const input = pack();
    const masses = new Float32Array(input.n);
    masses.set(weight);
    const pressure = contactPressure(masses, { sourceVertices: 2 });
    const output = withLayerPairs(
      { ...input, masses },
      weight.map((_, v) => ({ outerVertex: v, lowerTriangle: [9, 10, 11] })),
      pressure,
    );
    const terms = new Float32Array(output.terms);
    return weight.map((_, i) => terms[(input.termCount + i) * 20 + 9]!);
  };
  const full = packed([1, 1]);
  const split = packed([1, 0.25, 0.25, 0.5]);
  expect(split[0]).toBe(full[0]);
  expect(split.slice(1).reduce((a, b) => a + b)).toBe(full[1]);
});

it('keeps fastening endpoints when the operator reverses the order of the panels', () => {
  expect(fastenings).toEqual([
    { button: 'one', hole: 'two', top: 'two' },
    { button: 'three', hole: 'four', top: 'three' },
  ]);
  expect(
    closurePanels([], [{ over: 'three', under: 'four', by: 'closure', source: 'set' }]),
  ).toEqual([]);
});
it('uses the self-contact clearance for closed layers unless the caller supplies one', () => {
  for (const gap of [undefined, SELF_GAP * 2]) {
    const input = pack();
    const out = prepareShirt(input, { fastenings, gap });
    const data = new Float32Array(out.terms);
    expect(out.termCount).toBeGreaterThan(input.termCount);
    for (let i = input.termCount; i < out.termCount; i++)
      expect(data[i * 20 + 8]).toBe(Math.fround(gap ?? SELF_GAP));
  }
});

it('holds the loaded corners across the end of a closure and releases the unloaded edge', () => {
  const support = (weight: number, pointOnly = false) => {
    const input = pack();
    const at = (start: number) => ({
      vertices: [start, start + 1, start + 2],
      weights: [1 - weight, 0, weight],
    });
    input.manifest.closures[0] = { a: at(0), b: at(3) };
    for (const start of [0, 3]) {
      input.uv.set([0, 0.5, 0, 0, 1, 1], start * 2);
      input.positions.set([0, 0.5, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1], start * 4);
    }
    if (pointOnly) {
      // The opposite panel has a vertex at the same material station.
      // Its incident triangles touch the load at one point only.
      input.manifest.closures[0]!.b = { vertices: [3], weights: [1] };
      input.uv.set([0.5, 0.75, 0, 0, 1, 1], 6);
      input.positions.set([0.5, 0.75, 0, 1], 12);
    }
    const out = prepareShirt(input, { fastenings: fastenings.slice(0, 1) });
    return out.layerPairs.map(({ outerVertex }: { outerVertex: number }) => outerVertex);
  };
  expect(support(0.5)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(support(0)).toEqual([0, 1, 3, 4]);
  expect(support(0.5, true)).toEqual([1, 3, 4]);
});

it('keeps every packed stiffness and the contacts of each separate fastening', () => {
  const input = pack();
  const out = prepareShirt(input, { fastenings });
  expect(new Uint8Array(out.terms, 0, input.terms.byteLength)).toEqual(new Uint8Array(input.terms));
  const pairs: { outerVertex: number; side: number }[] = out.layerPairs;
  expect(pairs.map((p) => p.outerVertex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  expect(pairs.map((p) => p.side)).toEqual([-1, -1, -1, 1, 1, 1, 1, 1, 1, -1, -1, -1]);
});
it('keeps all vertices of a fastening in different solver groups after pressing layers', () => {
  for (const count of [5, 6]) {
    const input = pack();
    const words = new Uint32Array(input.terms);
    words.set([0, 1, 2, 3, 15, count, 4, 5]);
    const layers = withLayerPairs({ ...input, termCount: 1, terms: input.terms.slice(0, 80) }, [
      { outerVertex: 6, lowerTriangle: [9, 10, 11] },
    ]);
    const order = new Uint32Array(input.n);
    for (const [i, group] of layers.colorRanges.entries()) {
      for (let j = group.offset; j < group.offset + group.count; j++) order[layers.order[j]] = i;
    }
    expect(new Set(order.slice(0, count)).size).toBe(count);
    const { near } = selfTopology(layers);
    for (let i = 0; i < count; i++) {
      const row = [...near.slice(near[i], near[i + 1])];
      expect(row).toEqual(Array.from({ length: count }, (_, k) => k).filter((k) => k !== i));
    }
  }
});

it('separates pierced edges only with a known closure order and a surface crossing', () => {
  const packed = pack();
  const positions = packed.positions;
  // A cut edge passing through a face without projecting a vertex inside it.
  positions.set([-2, 0, -1, 0, 2, 0, 1, 0, 0, 3, 0, 0, -1, -1, 0, 0, 1, -1, 0, 0, 0, 1, 0, 0]);
  const layers = [
    { outerVertex: 0, lowerTriangle: [3, 4, 5], side: 1 },
    { outerVertex: 3, lowerTriangle: [0, 1, 2], side: -1 },
  ];
  const find = (list = layers) => crossedEdges(positions, packed.indices, panels, list, fastenings);
  expect(find([])).toEqual([]);
  const support = find();
  expect(support.length).toBeGreaterThan(0);
  const added = supportCrossings(packed, support, contactPressure(packed.masses), 0.001);
  const start = packed.termCount * 20;
  expect(added.termCount).toBe(packed.termCount + support.length);
  const info = new Uint32Array(added.terms);
  expect([...info.slice(start + 4, start + 8)]).toEqual([14, 4, 0, 1]);
  expect(new Float32Array(added.terms)[start + 8]).toBeCloseTo(0.001, 7);
  for (const i of [0, 1, 2]) positions[4 * i + 2] = 1;
  expect(find()).toEqual([]);
});

it('separates crossed edges on the same fastened panel without assigning a layer order', () => {
  const panel = [{ id: 'one', vertexStart: 0, vertexCount: 6 }];
  const positions = new Float32Array([
    -1, 0, 0.1, 0, 1, 0, 0.1, 0, 0, 0, -1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0,
  ]);
  const indices = Uint32Array.of(0, 1, 2, 3, 4, 5);
  const hits = () => crossedMargins(positions, indices, panel, fastenings);
  expect(crossedMargins(positions, indices, panel, [])).toEqual([]);
  expect(crossedMargins(positions, indices, panels, fastenings)).toEqual([]);
  expect(hits()).toHaveLength(1);
  const contact = hits()[0]!;
  if (!('direction' in contact)) throw Error('Expected separating axis');
  expect([contact.outerVertex, ...contact.lowerTriangle].sort()).toEqual([0, 1, 3, 4]);
  expect(contact.direction.z).toBe(contact.outerVertex < 3 ? -1 : 1);
  // Swapping the input faces, their winding, or the fastening
  // multiplicity cannot change the side preserved by the solver.
  const reverse = crossedMargins(positions, indices.reverse(), panel, [
    ...fastenings,
    ...fastenings,
  ]);
  expect(reverse).toEqual([contact]);
  indices.set([0, 1, 2, 0, 4, 5]);
  expect(hits()).toEqual([]);
  indices.set([0, 1, 2, 3, 4, 5]);
  positions[2] = positions[6] = -0.1;
  expect(hits()).toEqual([]);
});

it('separates ordered sewn plies only away from their common stitches', () => {
  const { positions, indices } = pack();
  positions.set([-2, 0, -1, 0, 2, 0, 1, 0, 0, 3, 0, 0, -1, -1, 0, 0, 1, -1, 0, 0, 0, 1, 0, 0]);
  const layers = [
    { outerVertex: 0, lowerTriangle: [3, 4, 5], side: 1 },
    { outerVertex: 3, lowerTriangle: [0, 1, 2], side: -1 },
  ];
  const pair = { over: 'one', under: 'two', by: 'sewn-layers', source: 'set' } as const;
  const find = (list: Parameters<typeof crossedPlies>[4], seams: [number, number][] = []) =>
    crossedPlies(positions, indices, panels, layers, list, seams);
  const hits = find([pair]);
  expect(hits.length).toBeGreaterThan(0);
  expect(
    find(
      [pair],
      [
        [0, 6],
        [6, 3],
      ],
    ),
  ).toEqual(hits);
  expect(find([pair], [[0, 3]])).toEqual([]);
  expect(find([pair], [[3, 0]])).toEqual([]);
  expect(find([{ ...pair, turned: { over: 'two', under: 'one', fold: 'turn' } }])).toEqual([]);
  expect(find([{ ...pair, source: 'derived' }])).toEqual([]);
  expect(find([{ ...pair, by: 'closure' }])).toEqual([]);
  expect(find([])).toEqual([]);
  expect(crossedPlies(positions, indices, panels, layers.slice(1), [pair], [])).toEqual([]);
});

it('guards only facing edge interiors within reach and preserves their settled gap', () => {
  const packed = pack();
  const positions = packed.positions;
  positions.set([
    -2, 0, 0.125, 0, 2, 0, 0.125, 0, 0, 3, 0.125, 0, -1, -1, 0, 0, 1, -1, 0, 0, 0, 1, 0, 0,
  ]);
  const layers = [
    { outerVertex: 0, lowerTriangle: [3, 4, 5], side: 1 },
    { outerVertex: 3, lowerTriangle: [0, 1, 2], side: -1 },
  ];
  const find = (reach: number, list = layers) =>
    crossedEdges(positions, packed.indices, panels, list, fastenings, reach);
  expect(find(0)).toEqual([]);
  expect(find(0.1)).toEqual([]);
  expect(find(0.2, [])).toEqual([]);
  const support = find(0.2);
  expect(support).toHaveLength(2);
  for (const gap of [0.0625, 0.25]) {
    const next = supportCrossings(packed, support, contactPressure(packed.masses), gap);
    const values = new Float32Array(next.terms, packed.termCount * 80);
    expect(values[8]).toBe(Math.min(gap, 0.125));
    expect(values[28]).toBe(values[8]);
  }
  expect(
    find(
      0.2,
      layers.map((l) => ({ ...l, side: -l.side })),
    ),
  ).toEqual([]);
});

it('pushes out an interior corner without tethering it beyond the touched face', () => {
  const packed = pack();
  packed.positions.set([
    0, 0, -0.5, 0, 1, 0, 0.5, 0, 0, 1, 0.5, 0, -3, -3, 0, 0, 3, -3, 0, 0, 0, 3, 0, 0,
  ]);
  const layers = [
    { outerVertex: 0, lowerTriangle: [3, 4, 5], side: 1 },
    { outerVertex: 3, lowerTriangle: [0, 1, 2], side: -1 },
  ];
  const hits = crossedEdges(packed.positions, packed.indices, panels, layers, fastenings);
  expect(hits).toHaveLength(1);
  expect(hits[0]).toMatchObject({ outerVertex: 0, lowerTriangle: [3, 4, 5], side: 1 });
  const result = supportCrossings(packed, hits, contactPressure(packed.masses), 0.001);
  const values = new Float32Array(result.terms, packed.termCount * 80);
  expect(values[12]).toBe(1);
  expect(values[15]).toBe(1);
  packed.positions[2] = 0.5;
  expect(crossedEdges(packed.positions, packed.indices, panels, layers, fastenings)).toEqual([]);
});

it('separates the opposite edges of a collapsed hinge on their original sides', () => {
  const panel = [{ id: 'test', vertexStart: 0, vertexCount: 4 }];
  const positions = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0]);
  const terms = new ArrayBuffer(80);
  new Uint32Array(terms).set([0, 1, 2, 3, 1, 4]);
  const find = (mm = 0.6) => hingeSupports(positions, terms, panel, () => mm);
  for (const sign of [-1, 1]) {
    positions[14] = sign * 0.0004;
    const contacts = find();
    expect(contacts).toHaveLength(1);
    const edge = contacts[0]!;
    if (!('direction' in edge)) throw Error('missing opposite edges');
    expect(edge.outerVertex).toBe(0);
    expect(edge.lowerTriangle).toEqual([2, 1, 3]);
    expect(Math.sign(edge.direction.z)).toBe(-sign);
    expect(edge.clearance).toBeCloseTo(0.0006, 12);
    expect(find(0.3)).toEqual([]);
  }
  expect(() => find(0)).toThrow('missing fabric thickness');
  new Float32Array(terms)[9] = Math.PI;
  expect(find()).toEqual([]);
  new Float32Array(terms)[9] = 0;
  new Uint32Array(terms)[5] = 0;
  expect(find()).toEqual([]);
  new Uint32Array(terms)[5] = 4;
  positions[13] = -1;
  expect(find()).toEqual([]);
});

it('reports a missing panel instead of selecting any other fastening', () => {
  expect(() => placketPairsFromPattern(pack(), { outer: 'missing', lower: 'two' })).toThrow(
    'Missing button or buttonhole panel',
  );
});
