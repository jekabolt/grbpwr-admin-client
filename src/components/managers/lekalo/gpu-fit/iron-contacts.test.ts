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
});
