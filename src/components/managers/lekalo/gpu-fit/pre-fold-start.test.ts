import { describe, it, expect } from 'vitest';
import { layPreFold, normalizedTurn, previewSection, turnPoint, type Turn } from './pre-fold-start';
import {
  gradedGuide,
  guideTranslation,
  pairedFoldSpan,
  preFoldGuides,
  sameGuide,
  withSavedGuides,
} from '../pre-fold-guides';
const turn: Turn = {
  side: 1,
  toward: 'inside',
  angle: 180,
  path: [
    [-1, 0],
    [1, 0],
  ],
  widthM: Math.PI * 0.001,
};
describe('material pre-fold', () => {
  it('retains the exact saved paths when the DXF guide is nearly identical', () => {
    const raw = [
      { x: 0, y: 1 },
      { x: 8, y: 1 },
    ];
    const a = [
      { x: 0.02, y: 1 },
      { x: 4, y: 1 },
      { x: 8, y: 1 },
    ];
    const b = [
      { x: 0, y: 1 },
      { x: 8, y: 1.01 },
    ];
    const entries = withSavedGuides([raw], [a, b], (path) => path);
    expect(entries).toEqual([
      { path: a, saved: a },
      { path: b, saved: b },
    ]);
    expect(entries[0]!.path).toBe(a);
    expect(raw[0]!.x).toBe(0);
  });
  it('matches different guide subdivisions in either direction without changing the saved line', () => {
    const guide = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 5 },
    ];
    const split = [guide[0]!, { x: 2, y: 0 }, ...guide.slice(1)];
    const other = split.map(({ x, y }) => ({ x: x + 3, y: y - 7 })).reverse();
    expect(sameGuide(guide, split)).toBe(true);
    expect(guideTranslation(guide, other)).toEqual({ x: 3, y: -7, reversed: true });
    expect(other[0]).toEqual({ x: 11, y: -2 });
    expect(guideTranslation(guide, [other[0]!, other.at(-1)!])).toBeUndefined();
    expect(
      guideTranslation(guide, [
        { x: 1, y: 2 },
        { x: 1, y: 2 },
      ]),
    ).toBeUndefined();
    expect(guideTranslation(guide, [split[0]!, { x: 2, y: 1 }, ...split.slice(2)])).toBeUndefined();
  });
  it('continues each end of a paired curve to the nearest seam without changing its interior', () => {
    const guide = [
      { x: 2, y: 1 },
      { x: 3, y: 2 },
      { x: 5, y: 2 },
    ];
    const contour = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ];
    const span = pairedFoldSpan(guide, contour);
    expect(span).toEqual([{ x: 1, y: 0 }, ...guide, { x: 6, y: 2 }]);
    expect(pairedFoldSpan(span, [...contour].reverse())).toEqual(span);
  });
  it('keeps neighbouring preview points together across the bisector of a curved guide', () => {
    const curve: Turn = {
      ...turn,
      path: [
        [-1, 0.1],
        [0, 0],
        [1, 0.1],
      ],
    };
    for (const side of [1, -1] as const) {
      const laid = (x: number) =>
        turnPoint([x, side * 0.1], [{ ...curve, side }], 0, previewSection);
      expect(laid(0).x).toBeCloseTo(0, 9);
      expect(laid(-1e-8).distanceTo(laid(1e-8))).toBeCloseTo(0, 7);
      expect(laid(-1e-8).x).toBeLessThan(laid(1e-8).x);
    }
  });
  it('retains the fixed side and leaves two radii between facing layers', () => {
    expect(turnPoint([0, -0.1], [turn]).toArray()).toEqual([0, -0.1, 0]);
    const p = turnPoint([0, 0.1], [turn]);
    expect(p.y).toBeCloseTo(-0.1, 8);
    expect(p.z).toBeCloseTo(0.002, 8);
  });
  it('carries a second turn in the frame left by the first', () => {
    const next: Turn = {
      ...turn,
      toward: 'outside',
      path: [
        [-1, 0.02],
        [1, 0.02],
      ],
    };
    const p = turnPoint([0, 0.1], [turn, next]);
    expect(p.y).toBeCloseTo(0.06, 8);
    expect(p.z).toBeCloseTo(0.004, 8);
  });
  it('leaves the cloth flat where two equal bends converge', () => {
    const second: Turn = {
      ...turn,
      toward: 'outside',
      path: [
        [0, 0],
        [1, 0.02],
      ],
    };
    const p = turnPoint([0, 0.1], [turn, second]);
    expect(p.y).toBeCloseTo(0.1, 8);
    expect(p.z).toBeCloseTo(0, 8);
  });
  it('centres the take-up and stops at a shared tip', () => {
    const a: Turn = {
      ...turn,
      path: [
        [0, 0],
        [1, 0],
      ],
    };
    const b: Turn = {
      ...a,
      toward: 'outside',
      path: [
        [0, 0],
        [1, 0.02],
      ],
    };
    const up = turnPoint([0.5, 0.1], [a, b]),
      down = turnPoint([0.5, -0.1], [a, b]);
    expect(up.y).toBeCloseTo(0.09, 8);
    expect(down.y).toBeCloseTo(-0.09, 8);
    expect(up.z + down.z).toBeCloseTo(0, 8);
    expect(turnPoint([-0.5, 0.1], [a, b]).toArray()).toEqual([-0.5, 0.1, 0]);
  });
  it('respects direction and full revolutions', () => {
    expect(normalizedTurn({ ...turn, angle: 270 })).toMatchObject({ angle: 90, toward: 'outside' });
    expect(turnPoint([0, 0.1], [normalizedTurn({ ...turn, angle: 360 })]).toArray()).toEqual([
      0, 0.1, 0,
    ]);
  });
  it('preserves the packed position stride on a rotated panel', () => {
    const mesh = {
      uv: new Float32Array([0, -1, 1, -1, 0, 1]),
      indices: [0, 1, 2],
      positions: new Float32Array([0, 2, -1, 7, 1, 2, -1, 8, 0, 2, 1, 9]),
    };
    expect(layPreFold(mesh, { vertexStart: 0, vertexCount: 3 }, [turn])).toBe(1);
    expect(mesh.positions[9]).toBeCloseTo(1.998, 6);
    expect(mesh.positions[10]).toBeCloseTo(-1, 6);
    expect(mesh.positions[11]).toBe(9);
  });
  it('tracks the source segments when joined guide indices change on a grade', () => {
    const line = (x: number, x2: number, y: number) => [
      { x, y },
      { x: x2, y },
    ];
    const source = [line(0, 1, 0), line(1, 2, 0), line(1, 4, 3), line(6, 4, 3)];
    const target = [line(0, 1, 0), line(2, 3, 0), line(1, 5, 6), line(9, 5, 6)];
    const guide = preFoldGuides(source)[1]!;
    expect(gradedGuide(source, target, guide)).toEqual(preFoldGuides(target)[2]);
    expect(gradedGuide(source, target, preFoldGuides(source)[0]!)).toBeUndefined();
    expect(gradedGuide(source, target.slice(1), guide)).toBeUndefined();
    expect(gradedGuide(source, target, line(1, 6, 1))).toBeUndefined();
  });
  it('joins split curves but keeps converging lines separate', () => {
    const center = { x: 0, y: 0 };
    expect(
      preFoldGuides([
        [{ x: -1, y: 1 }, center],
        [{ x: 1, y: 0.1 }, center],
      ]),
    ).toHaveLength(1);
    expect(
      preFoldGuides([
        [{ x: 0, y: 1 }, center],
        [{ x: 1, y: 1 }, center],
      ]),
    ).toHaveLength(2);
  });
});
