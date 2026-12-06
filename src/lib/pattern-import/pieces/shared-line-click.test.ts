// (iii) b9, 6 Dec: one click on a straight line takes every chain lying wholly on that line (within
// snapMm, carried on both ways) inside the piece's rings; a chain only partly on it is not widened
// to. Only a straight line is declared shared: a chain turning a corner carries one size's own side.
import { describe, expect, it } from 'vitest';

import type { Chain, ChainSet, PtMm } from '../types';
import { collinearChains, onOneStraightLine, pickStraight } from './shared-line';

const chain = (id: number, pts: PtMm[]): Chain => ({
  id,
  pts,
  closed: false,
  ranges: [],
  motif: null,
  style: 0,
  lengthMm: 0,
});
const v = (x: number, y0: number, y1: number): PtMm[] => [
  { x, y: y0 },
  { x, y: y1 },
];
const setOf = (chains: Chain[]): ChainSet => ({
  chains,
  classes: [],
  bundles: [],
  orphans: [],
  warnings: [],
});
const box = { minX: 0, minY: 0, maxX: 300, maxY: 600 };

describe('one click on a line printed once for several sizes', () => {
  const set = setOf([
    chain(0, v(100, 10, 500)), // clicked: one size row's piece of the centre front
    chain(1, v(100.2, 0, 300)), // another row's piece, 0.2 mm off: taken
    chain(2, v(100, 450, 520)), // a piece past the clicked one's end, on the same line: taken
    chain(3, [
      { x: 100, y: 480 },
      { x: 100, y: 530 },
      { x: 140, y: 560 },
    ]), // turns the hem corner: only partly on the line, not taken
    chain(4, v(100.5, 0, 300)), // 0.5 mm off: not on it within snap
    chain(5, v(100, 900, 1000)), // collinear but another piece's, outside the rings: not taken
  ]);

  it('takes every piece wholly on the straight line, inside the piece', () => {
    expect(collinearChains(set, 0, box)).toEqual({ chains: [0, 1, 2], straight: true, outside: 1 });
  });

  it('without the piece frame the collinear line of another piece would be taken', () => {
    expect(collinearChains(set, 0).chains).toEqual([0, 1, 2, 5]);
  });

  it('a clicked piece outside the rings gives the line but is not taken itself', () => {
    expect(collinearChains(set, 5, box)).toEqual({ chains: [0, 1, 2], straight: true, outside: 1 });
  });

  it('a chain that is not straight takes nothing', () => {
    expect(collinearChains(set, 3, box)).toEqual({ chains: [], straight: false, outside: 0 });
  });
});

describe('the click picks a straight line (the Oahu belt end, b9 6 Dec)', () => {
  // an L-shaped stroke runs along the belt end and up one size's side; the end is printed again
  // as a straight piece lying exactly on it — the click on the end finds both at the same distance
  const L: PtMm[] = [
    { x: 465, y: 1569.5 },
    { x: 533.5, y: 1569.5 },
    { x: 533.5, y: 1068 },
  ];
  const set = setOf([
    chain(0, L),
    chain(1, [
      { x: 466, y: 1569.43 },
      { x: 531.9, y: 1569.43 },
    ]),
  ]);

  it('an L over a straight line: the straight one', () => {
    expect(
      pickStraight(set, [
        { id: 0, d: 0.07 },
        { id: 1, d: 0.07 },
      ]),
    ).toBe(1);
    // nearest straight wins even when the L is nearer
    expect(
      pickStraight(set, [
        { id: 0, d: 0 },
        { id: 1, d: 0.9 },
      ]),
    ).toBe(1);
  });

  it('within snap of the nearest distance, the shortest straight one', () => {
    const two = setOf([chain(0, v(100, 0, 500)), chain(1, v(100.1, 10, 60))]);
    expect(
      pickStraight(two, [
        { id: 0, d: 0 },
        { id: 1, d: 0.1 },
      ]),
    ).toBe(1);
    expect(
      pickStraight(two, [
        { id: 0, d: 0 },
        { id: 1, d: 1 },
      ]),
    ).toBe(0);
  });

  it("a click on the L's side alone: refused, nothing is declared", () => {
    expect(pickStraight(set, [{ id: 0, d: 0.1 }])).toBeNull();
  });

  it('an answer whose key finds the L declares nothing', () => {
    expect(onOneStraightLine(set, [0])).toBe(false);
    expect(onOneStraightLine(set, [1])).toBe(true);
    expect(onOneStraightLine(set, [0, 1])).toBe(false);
  });

  it('what a click takes is one straight line by construction, even a piece bent within snap', () => {
    const s = setOf([
      chain(0, v(100, 10, 500)),
      chain(1, [
        { x: 100.25, y: 0 },
        { x: 99.75, y: 150 },
        { x: 100.25, y: 300 },
      ]), // within snap of chain 0's line, bent 0.5 mm against its own chord
      chain(2, v(100, 450, 520)),
    ]);
    const got = collinearChains(s, 0, box);
    expect(got.chains).toEqual([0, 1, 2]);
    expect(onOneStraightLine(s, got.chains)).toBe(true);
  });
});
