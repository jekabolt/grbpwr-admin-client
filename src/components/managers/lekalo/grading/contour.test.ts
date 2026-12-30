import { describe, expect, it } from 'vitest';
import { OutlineSpacingError, assertPatternOutline } from '../workspace-pieces';
import {
  adjacentGradeArcs,
  gradeAnchors,
  shiftGradeAnchor,
  orientInfluence,
  influenceWeights,
  type BoundOutline,
} from './contour';

const thin: BoundOutline = {
  outline: [
    [0, 0],
    [25, 0],
    [50, 0],
    [75, 0],
    [100, 0],
    [100, 2],
    [50, 2],
    [0, 2],
  ].map(([x, y]) => ({ x, y })),
  vertices: ['a', 'ab', 'b', 'bc', 'c', 'd', 'de', 'e'],
  bindings: new Map([
    ['A', 'a'],
    ['B', 'b'],
    ['C', 'c'],
    ['D', 'd'],
    ['E', 'e'],
  ]),
};

describe('grading between confirmed anchors', () => {
  it('distinguishes a shrinking closing segment from a crossing and respects dense imported samples', () => {
    const cut = (gap: number) => [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: gap },
    ];
    expect(() => assertPatternOutline(cut(0.033), cut(0.22))).toThrow(OutlineSpacingError);
    expect(() => assertPatternOutline(cut(0.033), cut(0.04))).not.toThrow();
    expect(() => assertPatternOutline(cut(0.05), cut(0.22))).not.toThrow();
  });
  it('pins sampled end tangents, tapers by measured distance and never borrows a vertex beyond the chosen limit', () => {
    const arc = {
      id: 'end',
      mm: 100,
      stations: [10, 30, 50, 70, 90].map((mm, index) => ({ index, mm })),
    };
    const weights = influenceWeights(arc, { fraction: 1, pin: true }, 'smooth').map((p) => p.w);
    expect(weights).toEqual([1, 0.84375, 0.5, 0.15625, 0]);
    expect(influenceWeights(arc, { fraction: 0.5, pin: false }, 'linear').map((p) => p.w)).toEqual([
      0.8, 0.4, 0, 0, 0,
    ]);
    expect(influenceWeights(arc, { fraction: 1, pin: true }, 'soft')[1].w).toBeGreaterThan(
      weights[1],
    );
    expect(() => influenceWeights(arc, { fraction: 0.1, pin: true }, 'soft')).toThrow(/pin/);
    expect(() =>
      influenceWeights(
        { ...arc, stations: arc.stations.slice(0, 1) },
        { fraction: 1, pin: true },
        'smooth',
      ),
    ).toThrow(/pin/);
  });
  it('applies the same asymmetric reach after reversal and fixes a sample exactly at the boundary', () => {
    const limits = orientInfluence(thin.outline);
    limits.before.fraction = 0.5;
    const out = shiftGradeAnchor(thin, 'B', { x: 0, y: -4 }, true, thin.outline, limits);
    expect(out[1]).toBe(thin.outline[1]);
    expect(out[3].y).toBe(-2);
    const reversed = {
      ...thin,
      vertices: [...thin.vertices].reverse(),
      outline: [...thin.outline].reverse(),
    };
    const alt = shiftGradeAnchor(reversed, 'B', { x: 0, y: -4 }, true, reversed.outline, limits);
    expect([...alt].reverse()).toEqual(out);
  });
  it('moves the adjacent arcs of a narrow panel without pulling on the opposite side', () => {
    const next = shiftGradeAnchor(thin, 'B', { x: 0, y: -4 });
    expect(next[2]).toEqual({ x: 50, y: -4 });
    expect(next[1].y).toBe(-2);
    expect(next[3].y).toBe(-2);
    for (const index of [0, 4, 5, 6, 7]) expect(next[index]).toBe(thin.outline[index]);
    expect(thin.outline[2].y).toBe(0);
    expect(adjacentGradeArcs({ ...thin, outline: next }, 'B').after.mm).toBeGreaterThan(50);
  });
  it('wraps over the ring start and follows identifiers through a different sampling order', () => {
    const rotated = {
      ...thin,
      outline: thin.outline.slice(2).concat(thin.outline.slice(0, 2)),
      vertices: thin.vertices.slice(2).concat(thin.vertices.slice(0, 2)),
    };
    expect(gradeAnchors(rotated).get('B')).toEqual({ x: 50, y: 0 });
    const { before, after } = adjacentGradeArcs(rotated, 'B');
    expect(before).toMatchObject({ id: 'A', mm: 50, stations: [{ index: 7, mm: 25 }] });
    expect(after).toMatchObject({ id: 'C', mm: 50 });
    const reverse = {
      ...thin,
      outline: [...thin.outline].reverse(),
      vertices: [...thin.vertices].reverse(),
    };
    expect(adjacentGradeArcs(reverse, 'B').before.id).toBe('C');
  });
  it('rejects a lost or ambiguous binding and a self-crossing result', () => {
    expect(() => gradeAnchors({ ...thin, vertices: thin.vertices.slice(1) })).toThrow(/changed/);
    expect(() =>
      gradeAnchors({
        ...thin,
        bindings: new Map([
          ['A', 'a'],
          ['B', 'a'],
        ]),
      }),
    ).toThrow(/bindings/);
    expect(() => shiftGradeAnchor(thin, 'B', { x: 0, y: 5 })).toThrow(/cross/);
    expect(() => shiftGradeAnchor(thin, 'Z', { x: 1, y: 0 })).toThrow(/Match/);
  });
});
