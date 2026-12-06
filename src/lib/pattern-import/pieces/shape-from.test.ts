import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceEdit, PieceFamily, PtMm } from '../types';
import { cutOf, hasCut, unconfirmedBy, unconfirmedStretches } from './operator-cut';
import {
  applyShapeFrom,
  hasOperatorDecision,
  measureShape,
  shapeFromEdit,
  shapeFromPrediction,
} from './shape-from';
import { unconfirmedText } from '../write/drawn';

const square = (x0: number, y0: number, s: number): PtMm[] => [
  { x: x0, y: y0 },
  { x: x0 + s, y: y0 },
  { x: x0 + s, y: y0 + s },
  { x: x0, y: y0 + s },
];
const pred = square(0, 0, 100);
const leak = (over: Partial<PieceCandidate> = {}): PieceCandidate =>
  ({
    seed: 3,
    rank: 0,
    outcome: 'leak',
    outer: [],
    areaMm2: 0,
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    gradeHint: { pred, from: [1, 2], refusals: [], extrapolated: true },
    ...over,
  }) as PieceCandidate;
const family = (c: PieceCandidate) => ({ seed: 3, candidates: [c] }) as unknown as PieceFamily;

describe('stage 3: take the shape from size M', () => {
  // three sides printed, the top one not; the left side runs on another size's outline
  const ink: PtMm[][] = [
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ],
    [
      { x: 0, y: 100 },
      { x: 0, y: 0 },
    ],
  ];
  const other = {
    rank: 1,
    ring: [
      { x: 0, y: -50 },
      { x: 0, y: 150 },
      { x: -60, y: 50 },
    ],
  };
  const m = measureShape(pred, ink, [other]);

  it('measures the prediction against the print and against the other sizes', () => {
    expect(m.lengthMm).toBe(400);
    expect(m.noPrintMm).toBeGreaterThan(95);
    expect(m.noPrintMm).toBeLessThan(102);
    expect(m.noPrint).toHaveLength(1);
    expect(m.noPrint[0].every((p) => p.y >= 99)).toBe(true);
    // the whole left side lies on size 1's outline
    expect(m.onOther[0].rank).toBe(1);
    expect(m.onOther[0].mm).toBeGreaterThan(95);
  });

  it('offers nothing without a prediction or with a cut already there', () => {
    expect(shapeFromPrediction(leak({ gradeHint: undefined }))).toBeUndefined();
    expect(shapeFromPrediction(leak({ operatorCorner: pred }))).toBeUndefined();
    expect(shapeFromPrediction(leak())).toBe(pred);
  });

  it('the confirmed prediction is the cut, marked as the operator’s and taken from M', () => {
    const c = leak();
    expect(hasCut(c)).toBe(false);
    const e = shapeFromEdit(c, m)!;
    const [f] = applyShapeFrom([family(c)], [e]);
    const got = f.candidates[0];
    expect(hasCut(got)).toBe(true);
    expect(cutOf(got)!.outer).toEqual(pred);
    expect(unconfirmedBy(got)).toEqual({
      by: 'operator',
      shapeFrom: [1, 2],
      noPrintMm: e.noPrintMm,
    });
    // what no print confirms is marked as drawn
    expect(unconfirmedStretches(got)).toHaveLength(1);
    expect(
      unconfirmedText({
        unconfirmed: { by: 'operator', shapeFromTokens: ['80', '84'], noPrintMm: 76 },
      }),
    ).toBe('SHAPE FROM 80-84 OPERATOR CONFIRMED');
  });

  it('undo (the edit dropped) gives the open size back; a changed prediction ignores the edit', () => {
    const c = leak();
    const e = shapeFromEdit(c, m)!;
    expect(applyShapeFrom([family(c)], [])[0].candidates[0]).toBe(c);
    const moved = leak({ gradeHint: { pred: square(1, 0, 100), from: [1, 2], refusals: [] } });
    const [f] = applyShapeFrom([family(moved)], [e as PieceEdit]);
    expect(hasCut(f.candidates[0])).toBe(false);
  });

  it('the fill lays the decision on even when nothing else is under review', () => {
    const e = shapeFromEdit(leak(), m)!;
    expect(hasOperatorDecision([e])).toBe(true);
    expect(hasOperatorDecision([{ kind: 'absent-size', seed: 3, rank: 0 } as PieceEdit])).toBe(
      true,
    );
    expect(hasOperatorDecision([])).toBe(false);
  });
});
