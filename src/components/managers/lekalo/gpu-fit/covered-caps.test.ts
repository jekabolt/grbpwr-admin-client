import { describe, expect, it } from 'vitest';
import { returnSpans } from './pre-fold-hold';
import { coveredCaps, openedHeads, capSupportShader, type SewingLayer } from './covered-caps';
import { selfTopology } from './vendor/cloth-gpu/src/solver.js';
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
  it('rests on the sewn side of an opened button, without joining the eye', () => {
    const input = mesh(),
      rest = input.positions.slice(),
      live = mesh(-1).positions;
    const head = {
      id: anchor.id,
      radiusM: cap.radiusM,
      heightM: cap.heightM,
      a: anchor.b,
      b: { vertices: [6, 7, 8], weights: [0.25, 0.25, 0.5] },
    };
    const close = (closed: { id: string }[]) =>
      openedHeads(
        input,
        live,
        panels,
        [head],
        closed,
        (p) => (p === panels[0] ? 0.4 : 0.6),
        pressure,
        0.0015,
      );
    expect(close([anchor])).toBe(input);
    const opened = close([]);
    expect(opened.termCount).toBe(1);
    expect(opened.positions).toBe(input.positions);
    expect(input.positions).toEqual(rest);
    expect(new Uint32Array(opened.terms).slice(0, 8)).toEqual(
      Uint32Array.of(0, 1, 2, 6, 16, 6, 7, 8),
    );
    expect(new Float32Array(opened.terms)[11]).toBe(-1);
    const terms = new Float32Array(opened.terms);
    expect(terms[13]).toBe(Math.fround(head.heightM + 0.0005));
    expect(terms[16]).toBe(Math.fround(0.0005));
    expect(() =>
      openedHeads(
        input,
        live,
        panels,
        [head],
        [],
        (p) => (p === panels[0] ? undefined : 0.6),
        pressure,
        0.0015,
      ),
    ).toThrow('Missing thickness for first');
    for (const i of [6, 7, 8]) live[4 * i] = 1;
    expect(close([])).toBe(input);
  });
  it('holds crossed edge interiors on two returns, with no fastener required', () => {
    const line = {
      panels: ['first'],
      preFold: true,
      angle: 180,
      path: [
        [-1, 0],
        [1, 0],
      ],
      pressed: false,
      toward: 'inside',
      side: 1,
      id: 'turn',
    } as const;
    const pack = {
      ...mesh(),
      uv: Float32Array.from([-1, -1, 1, -1, 0, -2, -1, 1, 1, 1, 0, 2]),
      indices: new Uint32Array([0, 1, 2, 3, 5, 4, 1, 0, 2]),
    };
    pack.positions.set([-0.02, 0.02, 0.002, 0, 0.02, 0.02, 0.002, 0, 0, -0.02, 0.002, 0], 12);
    const spans = returnSpans(pack, panels, [line, line], 0.002);
    expect(spans).toHaveLength(2);
    expect(spans).toContainEqual([0, 2, 3, 5]);
    expect(spans).toContainEqual([1, 2, 4, 5]);
    expect(returnSpans(pack, panels, [line], 0.001)).toEqual([]);
    expect(returnSpans(pack, panels, [{ ...line, angle: 90 }], 0.002)).toEqual([]);
    expect(returnSpans(pack, panels, [{ ...line, preFold: false }], 0.002)).toEqual([]);
    const supported = coveredCaps(
      pack,
      panels,
      [],
      [],
      () => undefined,
      pressure,
      0.0015,
      0.0015,
      undefined,
      spans,
    );
    expect(supported.termCount).toBe(2);
    expect(supported.incident.length).toBe(8);
    expect([...new Uint32Array(supported.terms).slice(4, 8)]).toEqual([14, 4, 0, 2]);
    expect(new Float32Array(supported.terms)[8]).toBe(Math.fround(0.0015));
    expect(pack.termCount).toBe(0);
  });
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
  it('threads the return at its material mark before the hole on either side', () => {
    for (const sign of [-1, 1]) {
      const seed = mesh(sign);
      const terms = new ArrayBuffer(80);
      new Uint32Array(terms).set([2, 9, 0, 0, 2, 2]);
      new Float32Array(terms).set([-1, 1, 0, 0, 420], 8);
      const sample = {
        ...seed,
        n: 15,
        terms,
        termCount: 1,
        positions: Float32Array.of(
          ...seed.positions,
          ...[-0.004, -0.002].flatMap((z) => [
            -1,
            -1,
            z * sign,
            0,
            1,
            -1,
            z * sign,
            0,
            0,
            1,
            z * sign,
            0,
          ]),
        ),
        indices: Uint32Array.of(...seed.indices, 9, 10, 11, 12, 14, 13),
        masses: new Float32Array(15).fill(1),
        ranges: new Uint32Array(60),
        uv: Float32Array.of(...new Array(18).fill(0), 2, 2, 4, 2, 3, 4, -1, -1, 1, -1, 0, 1),
      };
      const parts = [...panels, { id: 'base', vertexStart: 9, vertexCount: 6 }];
      const closure = {
        id: 'one',
        a: { vertices: [9, 10, 11], weights: [1, 0, 0] },
        b: { vertices: [2, 0, 1], weights: [1, 0, 0] },
      };
      const warnings: string[] = [];
      const build = (sewnReturn: [number, number], closed = true) =>
        coveredCaps(
          sample,
          parts,
          [{ ...pair, caps: [{ ...cap, sewnReturn }] }],
          closed ? [closure] : [],
          () => 0.6,
          pressure,
          0.0015,
          0.0015,
          (why) => warnings.push(why),
        );
      const next = build([0, 0]);
      const values = new Float32Array(next.terms);
      expect(next.termCount).toBe(5 + 3 * 3);
      const packed = new Uint32Array(next.terms);
      const seen = new Set<string>();
      for (let i = 5; i < next.termCount; i++) {
        const ids = [...packed.slice(20 * i, 20 * i + 4)];
        expect(ids.slice(0, 2).every((v) => v < 3)).toBe(true);
        expect(ids.slice(2).every((v) => v >= 12)).toBe(true);
        expect([...packed.slice(20 * i + 4, 20 * i + 8)]).toEqual([14, 4, 0, 2]);
        expect(values[20 * i + 8]).toBe(Math.fround(0.0015));
        for (const v of ids) {
          expect([...next.incident.slice(next.ranges[4 * v], next.ranges[4 * v + 1])]).toContain(i);
        }
        seen.add(ids.join('/'));
      }
      expect(seen.size).toBe(9);
      expect(values[12]).toBe(0);
      expect(new Float32Array(terms)[12]).toBe(420);
      expect([...values.slice(48, 51)]).toEqual([0.25, 0.5, 0.25]);
      expect(values[55]).toBeCloseTo(-sign * 0.002, 8);
      expect(values[75]).toBeCloseTo(sign * 0.0015, 8);
      expect(values[95]).toBeCloseTo(-sign * 0.002, 8);
      const neighbours = (s: typeof sample, i: number) => {
        const { near } = selfTopology(s);
        return [...near.slice(near[i], near[i + 1])];
      };
      // Within a folded ply the stitches still suppress self-contact.
      // Across the button thread neither face may be discarded.
      for (const i of [0, 1, 2]) {
        expect(neighbours(next, i)).toEqual(expect.arrayContaining([3, 4, 5]));
        expect(neighbours(next, i).every((j) => j < 6)).toBe(true);
      }
      for (const i of [12, 13, 14]) {
        expect(neighbours(next, i)).toEqual(expect.arrayContaining([9, 10, 11]));
        expect(neighbours(next, i).every((j) => j >= 9)).toBe(true);
      }
      expect(build([0, 0], false)).toBe(sample);
      expect(warnings).toEqual([]);
      const direct = coveredCaps(sample, parts, [pair], [closure], () => 0.6, pressure, 0.0015);
      const unchanged = (mark: [number, number]) => {
        const fallback = build(mark);
        expect(new Uint8Array(fallback.terms)).toEqual(new Uint8Array(direct.terms));
        expect(neighbours(fallback, 2)).toContain(9);
        expect(fallback.incident).toEqual(direct.incident);
        expect(fallback.ranges).toEqual(direct.ranges);
      };
      unchanged([9, 9]);
      unchanged([3, 3]);
      unchanged([NaN, 0]);
      // A reopened project can put the folded ply beyond the eye.
      for (let i = 12; i < 15; i++) sample.positions[4 * i + 2] = 0.002 * sign;
      unchanged([0, 0]);
      expect(warnings).toEqual([
        'Missing matching folded button point for one',
        'Check folded button layer order for one',
        'Missing button attachment coordinates for one',
        'Check folded button layer order for one',
      ]);
    }
  });
  it('uses the same clearance during line search and settling', () => {
    const source = capSupportShader(contactPositions(vbd));
    expect(settledContacts(source).match(/if t.info.x==16u/g)).toHaveLength(2);
    expect(() => capSupportShader('')).toThrow('Missing material shader');
  });
});
