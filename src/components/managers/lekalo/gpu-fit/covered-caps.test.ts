import { describe, expect, it } from 'vitest';
import { coveredCaps, capSupportShader, type SewingLayer } from './covered-caps';
import { withLayerPairs } from './vendor/cloth-gpu/src/package.js';
import vbd from './vendor/cloth-gpu/shaders/vbd.wgsl?raw';
import { contactPositions, settledContacts } from './pre-fold-contacts';

const panels = [
  { id: 'first', vertexStart: 0, vertexCount: 6 },
  { id: 'second', vertexStart: 6, vertexCount: 3 },
];
const anchor = { id: 'one', b: { vertices: [2, 0, 1], weights: [0.5, 0.25, 0.25] } };
const cap = { id: 'one', radiusM: 0.005, heightM: 0.003, folded: true };
const pair = { a: ['first'], b: ['second'], caps: [cap] };
const pressure = { stiffness: 5000, massRef: 1 };
function mesh(sign = 1) {
  const positions = Float32Array.from(
    [0, 0.002, 0.006].flatMap((z) => [
      -0.02,
      -0.02,
      z * sign,
      0,
      0.02,
      -0.02,
      z * sign,
      0,
      0,
      0.02,
      z * sign,
      0,
    ]),
  );
  return {
    n: 9,
    positions,
    indices: Uint32Array.from([0, 1, 2, 3, 5, 4, 6, 7, 8]),
    terms: new ArrayBuffer(0),
    termCount: 0,
    counts: {},
    masses: new Float32Array(9).fill(1),
    incident: new Uint32Array(0),
    ranges: new Uint32Array(36),
  };
}

describe('contact over a covered fastening', () => {
  it('leaves exposed and unfastened cloth untouched', () => {
    const pack = mesh();
    expect(coveredCaps(pack, panels, [pair], [], () => undefined, pressure, 0.0015)).toBe(pack);
    expect(coveredCaps(pack, panels, [], [anchor], () => undefined, pressure, 0.0015)).toBe(pack);
  });
  it('keeps the eye, folded surface, and thickness distinct on either side', () => {
    for (const sign of [-1, 1]) {
      const pack = coveredCaps(mesh(sign), panels, [pair], [anchor], () => 0.6, pressure, 0.0015);
      const data = new Float32Array(pack.terms);
      expect([...new Uint32Array(pack.terms).slice(0, 8)]).toEqual([3, 5, 4, 6, 16, 6, 7, 8]);
      expect([...data.slice(8, 12)]).toEqual([0.25, 0.5, 0.25, -sign]);
      expect(data[12]).toBe(Math.fround(cap.radiusM));
      expect(data[13]).toBe(Math.fround(cap.heightM + 0.0003));
      expect(pack.incident.length).toBe(6);
      expect(pack.termCount).toBe(1);
      const next = withLayerPairs(pack, [{ outerVertex: 0, lowerTriangle: [6, 7, 8] }]);
      const colors = new Map<number, number>();
      for (const [i, c] of next.colorRanges.entries())
        for (const v of next.order.slice(c.offset, c.offset + c.count)) colors.set(v, i);
      expect(new Set([3, 4, 5, 6, 7, 8].map((i) => colors.get(i))).size).toBe(6);
    }
  });
  it('does not need a turn when the head is attached to one ply', () => {
    const one = { ...pair, caps: [{ ...cap, folded: false }] };
    const pack = coveredCaps(mesh(), panels, [one], [anchor], () => 0.6, pressure, 0.0015);
    expect([...new Uint32Array(pack.terms).slice(0, 3)]).toEqual([0, 1, 2]);
  });
  it('names missing geometry instead of guessing its dimensions or ply', () => {
    const build = (layer: SewingLayer, mm?: number, pack = mesh()) =>
      coveredCaps(pack, panels, [layer], [anchor], () => mm, pressure, 0.0015);
    expect(() => build(pair)).toThrow('thickness');
    expect(() => build({ ...pair, caps: [{ ...cap, radiusM: 0 }] }, 0.6)).toThrow('radius');
    expect(() => build({ ...pair, caps: [cap, cap] }, 0.6)).toThrow('repeated');
    expect(() => build({ ...pair, b: [] }, 0.6)).toThrow('covering panel');
  });
  it('only skips a hole moved off its folded support and recovers when restored', () => {
    const pack = mesh();
    for (let i = 3; i < 6; i++) pack.positions[4 * i] = pack.positions[4 * i]! / 2;
    const layers = [{ ...pair, caps: [cap, { ...cap, id: 'two' }] }];
    const warnings: string[] = [];
    const run = (weight: number[]) =>
      coveredCaps(
        pack,
        panels,
        layers,
        [
          { ...anchor, b: { ...anchor.b, weights: weight } },
          { ...anchor, id: 'two' },
        ],
        () => 0.6,
        pressure,
        0.0015,
        0.0015,
        (why) => warnings.push(why),
      );
    const moved = run([0.25, 0.7, 0.05]);
    expect(moved.termCount).toBe(1);
    expect(warnings).toEqual(['Missing folded surface above fastening one']);
    expect(run([0.25, 0.4, 0.35]).termCount).toBe(2);
    expect(warnings).toHaveLength(1);
  });
  it('keeps the original terms when no hole has a covering face', () => {
    const pack = mesh();
    for (let i = 6; i < 9; i++) pack.positions[4 * i] = pack.positions[4 * i]! + 1;
    const notes: string[] = [];
    expect(
      coveredCaps(
        pack,
        panels,
        [pair],
        [anchor],
        () => 0.6,
        pressure,
        0.0015,
        0.0015,
        (s) => notes.push(s),
      ),
    ).toBe(pack);
    expect(notes).toEqual(['Missing cover over fastening one']);
  });
  it('passes a closed fastening through both plies and follows the turning direction', () => {
    for (const sign of [-1, 1]) {
      const seed = mesh(sign);
      const terms = new ArrayBuffer(80);
      new Uint32Array(terms).set([2, 9, 0, 0, 2, 2]);
      new Float32Array(terms).set([-1, 1, 0, 0, 420], 8);
      const sample = {
        ...seed,
        n: 10,
        terms,
        termCount: 1,
        positions: Float32Array.of(...seed.positions, 0, 0, -0.002 * sign, 0),
        masses: new Float32Array(10).fill(1),
        ranges: new Uint32Array(40),
      };
      const closure = {
        id: 'one',
        a: { vertices: [9], weights: [1] },
        b: { vertices: [2, 0, 1], weights: [1, 0, 0] },
      };
      const next = coveredCaps(sample, panels, [pair], [closure], () => 0.6, pressure, 0.0015);
      expect(next.termCount).toBe(3);
      expect([...new Uint32Array(next.terms).slice(40, 48)]).toEqual([3, 5, 4, 2, 15, 6, 0, 1]);
      const row = new Float32Array(next.terms).slice(48, 60);
      expect(row[4]).toBe(420);
      expect(row[7]).toBe(Math.fround(-0.002 * sign));
      expect([...row.slice(8, 11)]).toEqual([3, 5, 4]);
      expect(coveredCaps(sample, panels, [pair], [], () => 0.6, pressure, 0.0015)).toBe(sample);
    }
  });
  it('uses the same clearance during line search and settling', () => {
    const source = capSupportShader(contactPositions(vbd));
    expect(settledContacts(source).match(/if t.info.x==16u/g)).toHaveLength(2);
    expect(() => capSupportShader('')).toThrow('Missing material shader');
  });
});
