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
    const pack = mesh();
    pack.indices = Uint32Array.from([0, 1, 2, 6, 7, 8]);
    expect(() => build(pair, 0.6, pack)).toThrow('folded surface');
  });
  it('uses the same clearance during line search and settling', () => {
    const source = capSupportShader(contactPositions(vbd));
    expect(settledContacts(source).match(/if t.info.x==16u/g)).toHaveLength(2);
    expect(() => capSupportShader('')).toThrow('Missing material shader');
  });
});
