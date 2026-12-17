import { expect, it } from 'vitest';
import { placementSchema, temporaryPlacement } from './piece-hold';
const panels = [
  { id: 'one', vertexStart: 0, vertexCount: 4 },
  { id: 'two', vertexStart: 4, vertexCount: 3 },
];
function sample() {
  const positions = new Float32Array(28);
  positions[3] = 1;
  positions[6] = 0.75;
  const terms = new ArrayBuffer(6 * 80);
  const words = new Uint32Array(terms);
  const reals = new Float32Array(terms);
  const entries = [
    [0, 1, 2, 0, 0, 3],
    [0, 1, 2, 3, 1, 4],
    [4, 5, 6, 0, 0, 3],
    [0, 1, 4, 5, 1, 4],
    [0, 1, 0, 0, 2, 2],
    [0, 1, 2, 3, 14, 4],
  ];
  entries.forEach((xs, i) => {
    words.set(xs, 20 * i);
    reals.fill(1, 20 * i + 8, 20 * i + 20);
  });
  return { positions, terms };
}
it('pins only the chosen vertices without changing a permanent pin or the laid positions', () => {
  const p = sample(),
    q = temporaryPlacement(p, panels, { two: { frozen: true } });
  expect(q.positions.filter((_, i) => i % 4 === 3)).toEqual(
    new Float32Array([1, 0, 0, 0, 1, 1, 1]),
  );
  expect(q.positions[6]).toBe(0.75);
  expect(q.terms).toBe(p.terms);
  expect(p).toEqual(sample());
});
it('scales only the in-panel material weights and leaves the rest pose, joins, and contact alone', () => {
  const p = sample(),
    q = temporaryPlacement(p, panels, { one: { stiffnessMultiplier: 2 } });
  expect(q.positions).toBe(p.positions);
  const prior = new Float32Array(p.terms),
    data = new Float32Array(q.terms);
  expect([...data.keys()].filter((k) => data[k] !== prior[k])).toEqual([15, 16, 17, 28]);
  expect(data[28]).toBe(2);
  expect(q.changed).toBe(2);
  expect(p).toEqual(sample());
});
it('requires a valid piece and representable user-specified weights', () => {
  const p = sample();
  expect(() => temporaryPlacement(p, panels, { absent: { frozen: true } })).toThrow(
    'missing held piece',
  );
  expect(() => temporaryPlacement(p, panels, { one: { stiffnessMultiplier: 1e90 } })).toThrow(
    'check stiffness factor',
  );
  expect(placementSchema.safeParse({ stiffnessMultiplier: 1 }).success).toBe(false);
  expect(placementSchema.safeParse({ frozen: false }).success).toBe(false);
});
