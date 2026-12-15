import { expect, it } from 'vitest';
import { corners, ironSchema, mapIron, regionTest, regionsOverlap, type LayerPress } from '../iron';
import { panelThicknessMm } from '../cloth-cards';
import { ironContacts, syncPressGaps } from './iron-contacts';

const mesh = {
  positions: new Float32Array([0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0.02, 0.02, 0.004, 0]),
  uv: new Float32Array([0, 0, 0.1, 0, 0, 0.1, 0.2, 0.02]),
  indices: [0, 1, 2],
};
const panels = [
  { id: 'a', vertexStart: 0, vertexCount: 3 },
  { id: 'b', vertexStart: 3, vertexCount: 1 },
];
const press: LayerPress = {
  id: 'test',
  side: 1,
  upper: { kind: 'area', pieceId: 'b', points: corners({ x: 190, y: 10 }, { x: 210, y: 30 }) },
  lower: { kind: 'area', pieceId: 'a', points: corners({ x: 10, y: 10 }, { x: 30, y: 30 }) },
};
const thickness = ({ id }: { id: string }) => (id === 'a' ? 0.4 : 0.6);
it('preserves the optional timing when mapping paint to and from pattern coordinates', () => {
  const identity = (_id: string, p: { x: number; y: number }) => p;
  const early = ironSchema.parse({ ...press, beforePlay: true });
  expect(mapIron(early, identity).beforePlay).toBe(true);
  expect(mapIron(press, identity)).not.toHaveProperty('beforePlay');
  expect(ironSchema.safeParse({ ...press, beforePlay: 'true' }).success).toBe(false);
});

it('only starts pressing nearby aligned plies on the declared side', () => {
  const early = { ...press, beforePlay: true as const };
  expect(ironContacts(mesh, panels, early, thickness, 0.005)).toHaveLength(1);
  expect(() => ironContacts(mesh, panels, early, thickness, 0.003)).toThrow('align iron areas');
  expect(() => ironContacts(mesh, panels, early, thickness)).toThrow('missing contact distance');
  expect(() => ironContacts(mesh, panels, { ...early, side: -1 }, thickness, 0.005)).toThrow(
    'check iron side',
  );
  expect(ironContacts(mesh, panels, press, thickness, 0.003)).toHaveLength(1);
});

it('presses two covering triangles without reducing hardware height or unrelated gaps', () => {
  const words = new Uint32Array(20 * 5);
  const values = new Float32Array(words.buffer);
  for (const [i, ids] of [
    [0, 1, 2, 6, 7, 3],
    [3, 5, 6, 8, 1, 2],
    [6, 7, 8, 1, 2, 4],
    [0, 1, 2, 6, 7, 3],
    [3, 4, 5, 0, 1, 2],
  ].entries()) {
    words.set([...ids.slice(0, 4), 16, 6, ...ids.slice(4)], 20 * i);
    values[20 * i + 13] = 1;
    values[20 * i + 15] = i === 3 ? 0 : 1;
  }
  syncPressGaps(words.buffer, 4, ironContacts(mesh, panels, press, thickness));
  expect([13, 33, 53, 73, 93].map((i) => values[i])).toEqual([
    Math.fround(0.0005),
    Math.fround(0.0005),
    1,
    1,
    1,
  ]);
});

it('uses the material projection even when the lower corners are all outside the region', () => {
  const [pair] = ironContacts(mesh, panels, press, thickness);
  expect(pair).toEqual({ outerVertex: 3, lowerTriangle: [0, 1, 2], height: 0.0005 });
  expect(ironContacts(mesh, panels, { ...press, side: -1 }, thickness)[0]?.height).toBe(-0.0005);
});
it('uses both cards for pressure, including inherited materials on a split panel', () => {
  const lower = { ...panels[0]!, sourcePieceId: 'original', arealDensityKgPerM2: 0.18 };
  const measure = (panelFabrics: Record<string, { preset: string }>) =>
    ironContacts(mesh, [lower, panels[1]!], press, (panel) =>
      panelThicknessMm(panel, { panelFabrics }, 0.6),
    )[0]!.height;
  const original = { preset: 'linen' };
  const b = { preset: 'viscose' };
  expect(measure({})).toBeCloseTo(0.0006, 12);
  expect(measure({ original })).toBeCloseTo(0.00075, 12);
  expect(measure({ original, b })).toBeCloseTo(0.000615, 12);
  expect(measure({ original, a: b, b })).toBeCloseTo(0.00033, 12);
  expect(() => measure({ original, b: { preset: 'unknown' } })).toThrow('missing fabric thickness');
});
it('presses disjoint portions of one folded layer and rejects overlapping paint', () => {
  const single = [{ id: 'a', vertexStart: 0, vertexCount: 4 }];
  const upper = { ...press.upper, pieceId: 'a' };
  expect(ironContacts(mesh, single, { ...press, upper }, thickness)[0]?.height).toBe(0.0004);
  expect(() => ironContacts(mesh, single, { ...press, upper: press.lower }, thickness)).toThrow(
    'separate iron areas',
  );
});
it('refuses missing material, missed areas and distant projections off the selected triangle', () => {
  expect(() => ironContacts(mesh, panels, press, () => undefined)).toThrow(
    'missing fabric thickness',
  );
  const shifted = mapIron(press, (id, p) => (id === 'a' ? { x: p.x + 40, y: p.y } : p));
  expect(() => ironContacts(mesh, panels, { ...shifted, id: press.id }, thickness)).toThrow(
    'align iron areas',
  );
  const positions = mesh.positions.slice();
  positions[12] = 1;
  expect(() => ironContacts({ ...mesh, positions }, panels, press, thickness)).toThrow(
    'align iron areas',
  );
});
it('does not press through a nearby edge onto the opposite wall of a fold', () => {
  const lower = { ...press.lower, points: corners({ x: -1, y: -1 }, { x: 220, y: 120 }) };
  const raised = {
    ...press.upper,
    points: corners({ x: 195, y: 5 }, { x: 230, y: 35 }),
  };
  // The foot of point 6 misses the near face by 1 mm. Its normal
  // projection is inside the far face. Point 7 really covers the near face.
  const stacked = {
    positions: new Float32Array([
      0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0.021, 0, 0.2, 0, 0.121, 0, 0.2, 0, 0.021, 0.1, 0.2,
      0, 0.02, 0.02, 0.204, 0, 0.04, 0.02, 0.204, 0,
    ]),
    uv: new Float32Array([
      0, 0, 0.1, 0, 0, 0.1, 0.11, 0, 0.21, 0, 0.11, 0.1, 0.2, 0.02, 0.22, 0.02,
    ]),
  };
  const layers = [
    { id: 'a', vertexStart: 0, vertexCount: 6 },
    { id: 'b', vertexStart: 6, vertexCount: 2 },
  ];
  for (const indices of [
    [0, 1, 2, 3, 4, 5],
    [3, 4, 5, 0, 1, 2],
  ]) {
    const pairs = ironContacts(
      { ...stacked, indices },
      layers,
      { ...press, lower, upper: raised },
      thickness,
    );
    expect(pairs).toEqual([{ outerVertex: 7, lowerTriangle: [3, 4, 5], height: 0.0005 }]);
  }
});
it('presses an interior ridge but leaves the same edge free at a cut', () => {
  const shape = {
    positions: new Float32Array([
      0, -0.05, 0, 0, 0, 0.05, 0, 0, 0.05, 0, -0.05, 0, -0.05, 0, -0.05, 0, 0, 0, 0.001, 0,
    ]),
    uv: new Float32Array([0.02, 0, 0.02, 0.04, 0.04, 0.02, 0, 0.02, 0.2, 0.02]),
    indices: [1, 0, 2, 0, 1, 3],
  };
  const sheets = [
    { id: 'a', vertexStart: 0, vertexCount: 4 },
    { id: 'b', vertexStart: 4, vertexCount: 1 },
  ];
  const pairs = ironContacts(shape, sheets, press, thickness);
  expect(pairs).toHaveLength(1);
  expect(pairs[0]!.anchor!.toArray()).toEqual([0.5, 0.5, 0]);
  const reversed = ironContacts(
    { ...shape, indices: [0, 1, 3, 1, 0, 2] },
    sheets,
    press,
    thickness,
  );
  expect(reversed).toEqual(pairs);
  const turned = { ...shape, indices: [1, 3, 0, 0, 2, 1] };
  const again = ironContacts(turned, sheets, press, thickness);
  expect(again[0]!.lowerTriangle).toEqual([0, 2, 1]);
  expect(again[0]!.anchor!.toArray()).toEqual([0.5, 0, 0.5]);
  // Offset towards the other face while staying in the Voronoi
  // region of the ridge. Reversing the traversal cannot change it.
  shape.positions[16] = -0.0004;
  shape.positions[17] = 0.012;
  for (const indices of [
    [1, 0, 2, 0, 1, 3],
    [1, 3, 0, 0, 2, 1],
  ]) {
    const [pair] = ironContacts({ ...shape, indices }, sheets, press, thickness);
    expect(pair!.lowerTriangle).toContain(3);
    const anchor = pair!.anchor!.toArray();
    expect(anchor[pair!.lowerTriangle.indexOf(3)]).toBe(0);
    expect(anchor[pair!.lowerTriangle.indexOf(1)]).toBeCloseTo(0.62, 6);
  }
  for (const indices of [
    [1, 0, 2],
    [0, 1, 3],
    [1, 0, 2, 0, 1, 1],
    [1, 0, 2, 1, 0, 2],
    [1, 0, 2, 0, 1, 2],
    [1, 0, 2, 0, 1, 3, 0, 1, 3],
  ])
    expect(() => ironContacts({ ...shape, indices }, sheets, press, thickness)).toThrow(
      'align iron areas',
    );
});

it('does not pull an overhang sideways to a painted edge on the same flat surface', () => {
  const shape = {
    positions: new Float32Array([
      0, -0.05, 0, 0, 0, 0.05, 0, 0, 0.05, 0, 0, 0, -0.05, 0, 0, 0, 0.02, 0, 0.001, 0,
    ]),
    uv: new Float32Array([0.02, 0, 0.02, 0.04, 0.05, 0.02, 0, 0.02, 0.2, 0.02]),
  };
  const sheets = [
    { id: 'a', vertexStart: 0, vertexCount: 4 },
    { id: 'b', vertexStart: 4, vertexCount: 1 },
  ];
  const folded = [{ id: 'a', vertexStart: 0, vertexCount: 5 }];
  const same = { ...press, upper: { ...press.upper, pieceId: 'a' } };
  // The foot is at x = 32 mm, just outside the lower paint ending
  // at x = 30 mm. Its neighbouring face clamps to the edge at x = 20.
  for (const indices of [
    [1, 0, 2, 0, 1, 3],
    [0, 1, 3, 1, 0, 2],
  ]) {
    const input = { ...shape, indices };
    expect(() => ironContacts(input, sheets, press, thickness)).toThrow('align iron areas');
    expect(() => ironContacts(input, folded, same, thickness)).toThrow('align iron areas');
    const lower = { ...press.lower, points: corners({ x: 10, y: 10 }, { x: 40, y: 30 }) };
    const [pair] = ironContacts(input, sheets, { ...press, lower }, thickness);
    expect(pair!.lowerTriangle).toEqual([1, 0, 2]);
    expect(pair!.anchor).toBeUndefined();
  }
});

it('does not press through an unpainted wall of the lower piece', () => {
  const shape = {
    positions: new Float32Array([
      0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0.1, 0, 0.01, 0, 0, 0.1, 0.01, 0, 0.02,
      0.02, 0.011, 0,
    ]),
    uv: new Float32Array([0, 0, 0.1, 0, 0, 0.1, 0.12, 0, 0.22, 0, 0.12, 0.1, 0.2, 0.02]),
  };
  const sheets = [
    { id: 'a', vertexStart: 0, vertexCount: 6 },
    { id: 'b', vertexStart: 6, vertexCount: 1 },
  ];
  for (const indices of [
    [0, 1, 2, 3, 4, 5],
    [3, 4, 5, 0, 1, 2],
  ]) {
    const input = { ...shape, indices };
    expect(() => ironContacts(input, sheets, press, thickness)).toThrow('align iron areas');
    // When folding a single piece, a neighbouring triangle on the
    // upper ply must not hide the specified opposite surface.
    const single = [{ id: 'a', vertexStart: 0, vertexCount: 7 }];
    const upper = { ...press.upper, pieceId: 'a' };
    const [pair] = ironContacts(input, single, { ...press, upper }, thickness);
    expect(pair!.lowerTriangle).toEqual([0, 1, 2]);
  }
});

it('supports a surrounded peak only while its ring is closed', () => {
  const shape = {
    positions: new Float32Array([
      0, 0, 0, 0, 0.05, 0, -0.01, 0, 0, 0.05, -0.01, 0, -0.05, 0, -0.01, 0, 0, -0.05, -0.01, 0, 0,
      0, 0.001, 0,
    ]),
    uv: new Float32Array([0.02, 0.02, 0.04, 0.02, 0.02, 0.04, 0, 0.02, 0.02, 0, 0.2, 0.02]),
    indices: [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1],
  };
  const sheets = [
    { id: 'a', vertexStart: 0, vertexCount: 5 },
    { id: 'b', vertexStart: 5, vertexCount: 1 },
  ];
  const pairs = ironContacts(shape, sheets, { ...press, side: -1 }, thickness);
  expect(pairs).toHaveLength(1);
  expect(pairs[0]!.height).toBe(-0.0005);
  expect(pairs[0]!.anchor!.toArray()).toEqual([1, 0, 0]);
  shape.indices.splice(-3);
  expect(() => ironContacts(shape, sheets, press, thickness)).toThrow('align iron areas');
});

it('measures a stroke by full width and checks crossing paths, including their ends', () => {
  const stroke = {
    kind: 'line' as const,
    pieceId: 'a',
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    widthMm: 10,
  };
  expect(regionTest(stroke)({ x: 50, y: 5 })).toBe(true);
  expect(regionTest(stroke)({ x: 50, y: 6 })).toBe(false);
  expect(
    regionsOverlap(stroke, {
      ...stroke,
      points: [
        { x: 50, y: -40 },
        { x: 50, y: 40 },
      ],
    }),
  ).toBe(true);
  expect(
    regionsOverlap(stroke, {
      ...stroke,
      points: [
        { x: 110, y: 0 },
        { x: 130, y: 0 },
      ],
    }),
  ).toBe(true);
  expect(ironSchema.safeParse({ ...press, upper: { ...stroke, widthMm: undefined } }).success).toBe(
    false,
  );
});
it('only replaces existing contact clearances within the selected pair, on both sides', () => {
  const terms = new ArrayBuffer(4 * 80);
  const words = new Uint32Array(terms);
  const values = new Float32Array(terms);
  const ids = [
    [3, 0, 1, 2],
    [0, 3, 7, 8],
    [0, 1, 2, 4],
    [3, 0, 1, 2],
  ];
  ids.forEach((face, i) => {
    words.set([...face, 14, 4], 20 * i);
    values[20 * i + 8] = 1;
  });
  syncPressGaps(terms, 3, ironContacts(mesh, panels, press, thickness));
  expect(values[8]).toBeCloseTo(0.0005, 7);
  expect(values[28]).toBeCloseTo(0.0005, 7);
  expect(values[48]).toBe(1);
  expect(values[68]).toBe(1);
  values[68] = -1;
  syncPressGaps(terms, 4, ironContacts(mesh, panels, press, thickness));
  expect(values[68]).toBeCloseTo(-0.0005, 7);
});
