import { describe, expect, it } from 'vitest';
import {
  applyFoldLines,
  foldBandWidth,
  foldPathForPanel,
  plyProfile,
  FOLD_TURN_LIMIT_DEG,
  sideDistance,
  uncapFoldHinges,
  type SceneFoldLine,
} from './fold-terms';

/** A flat triangulated grid panel (step h metres, diagonal (i,j)-(i+1,j+1)) with a hinge on every
 * inner edge, as the package writes them: [edge, edge, wing, wing]. */
function grid(panels: { id: string; at: [number, number]; size: [number, number] }[], h = 0.005) {
  const uv: number[] = [];
  const hinges: number[][] = [];
  const out: { id: string; vertexStart: number; vertexCount: number }[] = [];
  for (const { id, at, size } of panels) {
    const start = uv.length / 2;
    const nx = Math.round(size[0] / h) + 1,
      ny = Math.round(size[1] / h) + 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) uv.push(at[0] + i * h, at[1] + j * h);
    const v = (i: number, j: number) => start + j * nx + i;
    const wings = new Map<string, number[]>();
    const add = (a: number, b: number, wing: number) => {
      const key = `${Math.min(a, b)},${Math.max(a, b)}`;
      wings.set(key, [...(wings.get(key) ?? []), wing]);
    };
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++)
        for (const [a, b, c] of [
          [v(i, j), v(i + 1, j), v(i + 1, j + 1)],
          [v(i, j), v(i + 1, j + 1), v(i, j + 1)],
        ] as const) {
          add(a, b, c);
          add(b, c, a);
          add(c, a, b);
        }
    for (const [key, [w2, w3]] of wings)
      if (w3 !== undefined) hinges.push([...key.split(',').map(Number), w2!, w3]);
    out.push({ id, vertexStart: start, vertexCount: nx * ny });
  }
  const terms = new ArrayBuffer(80 * (hinges.length + 1));
  const words = new Uint32Array(terms),
    reals = new Float32Array(terms);
  hinges.forEach((ids, t) => {
    words.set(ids, 20 * t);
    words[20 * t + 4] = 1;
    reals[20 * t + 8] = 0.5;
    reals[20 * t + 10] = 7;
  });
  // one stretch term, which a fold never touches
  words.set([0, 1, 2, 0, 0], 20 * hinges.length);
  return {
    pack: { n: uv.length / 2, terms, termCount: hinges.length + 1, uv: new Float32Array(uv) },
    panels: out,
    words,
    reals,
    uv: new Float32Array(uv),
  };
}

/** Shirting cotton, 0.6 mm, with the 1.5 mm layer gap. */
const FABRIC = { thicknessM: 0.0006, gapM: 0.0015 };

const line = (over: Partial<SceneFoldLine> = {}): SceneFoldLine => ({
  id: 'collar',
  panels: ['A'],
  path: [
    [-1, 0.05],
    [1, 0.05],
  ],
  side: 1,
  toward: 'outside',
  angle: 160,
  pressed: true,
  ...over,
});

describe('fold line on the bend terms', () => {
  it('uses the second selected guide even when the panel margins differ', () => {
    const g = grid([
      { id: 'A', at: [0, 0], size: [0.1, 0.1] },
      { id: 'B', at: [0.2, 0], size: [0.1, 0.15] },
    ]);
    const pair = line({ preFold: true, panels: ['A', 'B'], innerOffset: [0.2, 0.025] });
    const path = foldPathForPanel(pair, g.panels[1]!, g.panels, g.uv);
    expect(path[0]![1]).toBeCloseTo(0.075, 8);
    const result = applyFoldLines(g.pack, g.panels, [pair], FABRIC);
    expect(result.lines[0]!.panels).toEqual(['A', 'B']);
  });

  it('counts shared hinges once where opposite creases coincide', () => {
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const a = line({ preFold: true, angle: 180, pressWeight: 2 });
    const result = applyFoldLines(
      g.pack,
      g.panels,
      [a, { ...a, id: 'return', toward: 'inside' }],
      FABRIC,
    );
    expect(result.hinges.length).toBeGreaterThan(0);
    for (const t of result.hinges) {
      expect(g.reals[20 * t + 9]).toBeCloseTo(0, 6);
      expect(g.reals[20 * t + 8]).toBe(1);
    }
  });

  it('keeps the prescribed separation and gives the outer ply a gentler bend', () => {
    const pitch = FABRIC.gapM + FABRIC.thicknessM;
    const width = Math.PI * pitch;
    for (const d of [-width, -width / 4, 0, width / 4, width]) {
      const [x, y] = plyProfile(d, width, Math.PI, -pitch / 2);
      const [u, v] = plyProfile(d, width, Math.PI, pitch / 2);
      expect(Math.hypot(x - u, y - v)).toBeCloseTo(pitch, 9);
    }
    const g = grid([
      { id: 'B', at: [0.2, 0], size: [0.1, 0.1] },
      { id: 'A', at: [0, 0], size: [0.1, 0.1] },
    ]);
    const result = applyFoldLines(
      g.pack,
      g.panels,
      [line({ preFold: true, panels: ['A', 'B'], angle: 180 })],
      FABRIC,
    );
    const peak = (start: number) =>
      Math.max(
        ...result.hinges
          .filter((t) => Math.floor(g.words[t * 20]! / g.panels[0]!.vertexCount) === start)
          .map((t) => Math.abs(g.reals[t * 20 + 9]!)),
      );
    expect(peak(1)).toBeGreaterThan(0);
    expect(peak(1)).toBeLessThan(peak(0));
  });

  it('measures the side of a polyline', () => {
    const path = [
      [0, 0],
      [1, 0],
    ] as const;
    expect(sideDistance([0.5, 0.2], path, 1)).toBeCloseTo(0.2, 9);
    expect(sideDistance([0.5, -0.2], path, 1)).toBeCloseTo(-0.2, 9);
    expect(sideDistance([0.5, 0.2], path, -1)).toBeCloseTo(-0.2, 9);
  });

  it('turns only the hinges in the band, keeps the fabric weight at strength 1 and lifts a pressed cap', () => {
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const result = applyFoldLines(g.pack, g.panels, [line()], FABRIC);
    expect(result.hinges.length).toBeGreaterThan(0);
    expect(result.lines).toMatchObject([
      { id: 'collar', panels: ['A'], hinges: result.hinges.length },
    ]);
    const set = new Set(result.hinges);
    for (let t = 0; t < g.pack.termCount - 1; t++) {
      const o = 20 * t;
      const y = [2, 3].map((k) => g.uv[2 * g.words[o + k]! + 1]!);
      const inBand = y.some((v) => v > 0.044 - 1e-9) && y.some((v) => v < 0.056 + 1e-9);
      if (!set.has(t)) {
        expect(g.reals[o + 9]).toBe(0);
        expect(g.reals[o + 8]).toBe(0.5);
        continue;
      }
      expect(inBand).toBe(true);
      // an exact fold keeps each cell's two triangles in one plane: the hinges along the line turn,
      // the diagonals do not
      const along = g.uv[2 * g.words[o]! + 1] === g.uv[2 * g.words[o + 1]! + 1];
      if (!along) expect(Math.abs(g.reals[o + 9]!)).toBeLessThan(1e-4);
      expect(Math.abs(g.reals[o + 9]!)).toBeLessThanOrEqual((160 * Math.PI) / 180 + 1e-6);
      expect(g.reals[o + 8]).toBeCloseTo(0.5, 5);
    }
    // the chain of triangles up one column (its horizontal edges and diagonals) carries exactly the
    // whole angle: each hinge takes its own dihedral of the band laid onto the fold
    const column = result.hinges.filter((t) => {
      const o = 20 * t;
      return (
        new Set([g.words[o]! % 21, g.words[o + 1]! % 21]).size === 2 &&
        [4, 5].includes(g.words[o]! % 21) &&
        [4, 5].includes(g.words[o + 1]! % 21)
      );
    });
    const total = column.reduce((s, t) => s + Math.abs(g.reals[20 * t + 9]!), 0);
    expect(total).toBeCloseTo((160 * Math.PI) / 180, 4);
    expect(
      new Set(
        column
          .filter((t) => Math.abs(g.reals[20 * t + 9]!) > 1e-4)
          .map((t) => Math.sign(g.reals[20 * t + 9]!)),
      ).size,
    ).toBe(1);

    uncapFoldHinges(g.pack.terms, result.uncap);
    for (const t of result.uncap) expect(g.reals[20 * t + 10]).toBe(0);
    expect(g.reals[20 * 0 + 10]).toBe(result.uncap.includes(0) ? 0 : 7);
  });

  it('weighs the band by the line strength and stops the turn at the limit', () => {
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const result = applyFoldLines(g.pack, g.panels, [line({ pressWeight: 4, angle: 180 })], FABRIC);
    expect(result.hinges.length).toBeGreaterThan(0);
    for (const t of result.hinges) expect(g.reals[20 * t + 8]).toBeCloseTo(0.5 * 4, 5);
    const column = result.hinges.filter((t) => {
      const o = 20 * t;
      return (
        new Set([g.words[o]! % 21, g.words[o + 1]! % 21]).size === 2 &&
        [4, 5].includes(g.words[o]! % 21) &&
        [4, 5].includes(g.words[o + 1]! % 21)
      );
    });
    const total = column.reduce((s, t) => s + Math.abs(g.reals[20 * t + 9]!), 0);
    expect(total).toBeCloseTo((FOLD_TURN_LIMIT_DEG * Math.PI) / 180, 4);
  });

  it('inside turns the other way; not pressed keeps weight and cap', () => {
    const out = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const inn = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const a = applyFoldLines(out.pack, out.panels, [line()], FABRIC);
    const b = applyFoldLines(
      inn.pack,
      inn.panels,
      [line({ toward: 'inside', pressed: false })],
      FABRIC,
    );
    expect(b.hinges).toEqual(a.hinges);
    expect(b.uncap).toEqual([]);
    for (const t of a.hinges) {
      expect(inn.reals[20 * t + 9]).toBeCloseTo(-out.reals[20 * t + 9]!, 6);
      expect(inn.reals[20 * t + 8]).toBe(0.5);
    }
  });

  it('folds a ply of the same shape at the same place and skips one of another shape', () => {
    const g = grid([
      { id: 'A', at: [0, 0], size: [0.1, 0.1] },
      { id: 'B', at: [0.3, 0.2], size: [0.1, 0.1] },
      { id: 'C', at: [0.6, 0], size: [0.05, 0.1] },
    ]);
    const result = applyFoldLines(g.pack, g.panels, [line({ panels: ['A', 'B', 'C'] })], FABRIC);
    expect(result.lines[0]!.panels).toEqual(['A', 'B']);
    const per = (id: string) => {
      const p = g.panels.find((q) => q.id === id)!;
      return result.hinges
        .filter(
          (t) =>
            g.words[20 * t]! >= p.vertexStart && g.words[20 * t]! < p.vertexStart + p.vertexCount,
        )
        .map((t) => g.reals[20 * t + 9]!);
    };
    // the same angles, up to the float32 chart of a ply placed elsewhere
    expect(per('B').length).toBe(per('A').length);
    per('B').forEach((v, i) => expect(v).toBeCloseTo(per('A')[i]!, 3));
    expect(per('C')).toEqual([]);
  });

  it('lets the angle die out toward the ends with taper', () => {
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const path = [
      [0, 0.05],
      [0.1, 0.05],
    ] as const;
    const result = applyFoldLines(g.pack, g.panels, [line({ path, taper: 4 })], FABRIC);
    // a column's chain carries 1 - u^4 of the angle, u = 0 mid-line, 1 at the ends
    const columnTotal = (i: number) =>
      result.hinges
        .filter((t) => {
          const o = 20 * t;
          const a = g.words[o]! % 21,
            b = g.words[o + 1]! % 21;
          return a !== b && [i, i + 1].includes(a) && [i, i + 1].includes(b);
        })
        .reduce((s, t) => s + Math.abs(g.reals[20 * t + 9]!), 0);
    const whole = (160 * Math.PI) / 180;
    expect(columnTotal(10) / whole).toBeGreaterThan(0.99);
    expect(columnTotal(0) / whole).toBeLessThan(0.3);
    expect(columnTotal(15) / whole).toBeCloseTo(1 - 0.525 ** 4, 1);
  });

  it('spreads the turn over the arc of the fabric bent onto itself, not narrower than the mesh', () => {
    // two plies of 0.6 mm with a 1.5 mm gap folded right over: the stack's middle on a 2.1 mm radius
    expect(foldBandWidth(FABRIC, 2, Math.PI, 0.001)).toBeCloseTo(0.0021 * Math.PI, 9);
    expect(foldBandWidth(FABRIC, 2, Math.PI, 0.008)).toBe(0.008);
    expect(foldBandWidth(FABRIC, 1, 0, 0.005)).toBe(0.005);
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const result = applyFoldLines(g.pack, g.panels, [line()], FABRIC);
    // one ply on a 5 mm grid: the arc (2.9 mm) is under the mesh, so the band is one cell across
    expect(result.lines[0]!.widthMm).toBeCloseTo(5, 4);
  });

  it('leaves the terms alone for an unknown panel or an empty line', () => {
    const g = grid([{ id: 'A', at: [0, 0], size: [0.1, 0.1] }]);
    const before = new Uint8Array(g.pack.terms.slice(0));
    const result = applyFoldLines(
      g.pack,
      g.panels,
      [line({ panels: ['X'] }), line({ path: [[0, 0]] })],
      FABRIC,
    );
    expect(result.hinges).toEqual([]);
    expect(new Uint8Array(g.pack.terms)).toEqual(before);
  });
});
