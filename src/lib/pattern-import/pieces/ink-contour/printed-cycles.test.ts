import { describe, expect, it } from 'vitest';
import { comparePrintedCycle } from './compare-printed-cycle';
import { printedCycles } from './printed-cycles';
import type { PrintedSpan } from './printed-spans';

const pt = (x: number, y: number) => ({ x, y });
const sides = [
  [pt(1, 0), pt(9, 0)],
  [pt(10, 1), pt(10, 9)],
  [pt(9, 10), pt(1, 10)],
  [pt(0, 9), pt(0, 1)],
];
const vertices = [pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 0)];
const ref = (op: number) => ({ file: 'page', page: 0, op, sub: 0 });
const spans: PrintedSpan[] = sides.map((side, i) => {
  const next = (i + 1) % sides.length;
  return {
    page: 0,
    ops: [i, 100 + i, next],
    anchors: [ref(i), ref(next)],
    points: [side[0], side[1], vertices[i], sides[next][0], sides[next][1]],
    sides: () => [side.slice().reverse(), sides[next]],
  };
});
describe('closing one printed route by its PDF paths', () => {
  it('covers both orders and arbitrary start points on the same shown ring', () => {
    const [cycle] = printedCycles(spans.slice().reverse());
    for (const shown of [
      vertices,
      vertices.slice().reverse(),
      [...vertices.slice(2), ...vertices.slice(0, 2)],
    ]) {
      const match = comparePrintedCycle(shown, cycle.legs);
      expect(match).toHaveLength(8);
      expect(Math.max(...match!.map((m) => m.deviation))).toBeLessThan(1e-9);
    }
  });
  it('requires both ends of each visible path even when another path lands on exactly the same coordinates', () => {
    const changed: PrintedSpan = { ...spans[0], anchors: [ref(0), ref(8)] };
    expect(printedCycles([changed, ...spans.slice(1)])).toHaveLength(0);
    expect(
      printedCycles([{ ...spans[0], sides: () => undefined }, ...spans.slice(1)]),
    ).toHaveLength(0);
    expect(printedCycles([...spans, { ...spans[1] }])).toHaveLength(0);
  });
  it('measures a cut across white and an excursion between source vertices', () => {
    const [cycle] = printedCycles(spans);
    const cut = [pt(9, 0), pt(10, 1), ...vertices.slice(1)];
    expect(Math.max(...comparePrintedCycle(cut, cycle.legs)!.map((m) => m.deviation))).toBeCloseTo(
      Math.SQRT1_2,
    );
    const jumped = [
      vertices[0],
      pt(10, 4),
      pt(10.32, 4.4),
      pt(10.32, 5),
      pt(10, 5.4),
      ...vertices.slice(1),
    ];
    expect(
      Math.max(...comparePrintedCycle(jumped, cycle.legs)!.map((m) => m.deviation)),
    ).toBeGreaterThanOrEqual(0.32);
  });
});
