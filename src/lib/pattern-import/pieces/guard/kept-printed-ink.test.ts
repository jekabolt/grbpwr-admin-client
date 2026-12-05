// R2 (Harrington r10, 6 Dec): one line put into size 36 by the operator (LINEFIX) dropped size 36's
// printed layer — all seven 36 outlines lost their printed-marks source (3 leaks). A layer is read
// by the row's legend pen, not by its chains; only a legend split or move puts the pen in question.
import { describe, expect, it } from 'vitest';

import { assignChains, lineKeys } from '../../chains/assign';
import type { Chain, ChainSet, LineClass, PtMm, Style } from '../../types';
import { keptPrintedInk } from './pdf-ink';

const style = {
  id: 0,
  strokeRgb: [0, 0, 0],
  widthMm: 0.3,
  dash: null,
  fill: null,
} as unknown as Style;

const chain = (id: number, x: number): Chain => ({
  id,
  pts: [
    { x, y: 0 },
    { x, y: 100 },
  ],
  closed: false,
  ranges: [],
  motif: null,
  style: 0,
  lengthMm: 100,
});

const row = (id: number, role: LineClass['role'], label: string | null, chains: number[]) => ({
  id,
  role,
  sizeLabel: label,
  chains,
  totalLengthMm: chains.length * 100,
  evidence: [],
  confidence: 1,
});

const proposed: ChainSet = {
  chains: [chain(0, 0), chain(1, 10), chain(2, 20)],
  classes: [row(0, 'size', '34', [0]), row(1, 'size', '36', [1]), row(2, 'ignore', null, [2])],
  bundles: [],
  orphans: [],
  warnings: [],
};
const run = {
  sizes: [
    { label: '34', classId: 0 },
    { label: '36', classId: 1 },
  ],
} as unknown as Parameters<typeof keptPrintedInk>[0];
const ink = (x: number): PtMm[][] => [
  [
    { x, y: 0 },
    { x, y: 1 },
  ],
];
const layers = new Map([
  ['34', ink(0)],
  ['36', ink(10)],
]);
const kept = (legend: ChainSet, current: ChainSet) =>
  keptPrintedInk(run, layers, proposed, legend, current).map((l) => l.sourceLabel);

describe('printed layers after the operator answers', () => {
  it('a line put into a size row keeps that row its layer', () => {
    const key = lineKeys(proposed, [style], undefined, 0)[2].key;
    const { set, report } = assignChains(proposed, [style], undefined, 0, [
      { sheet: 0, keys: [key], to: { row: '#1' } },
    ]);
    expect(report.applied.map((a) => a.chains)).toEqual([[2]]);
    expect(set.classes.find((c) => c.id === 1)!.chains).toEqual([1, 2]);
    expect(kept(proposed, set)).toEqual(['34', '36']);
  });

  it('a split row drops its layer, as before', () => {
    const split: ChainSet = {
      ...proposed,
      classes: [row(0, 'size', '34', [0]), row(1, 'size', '36', []), row(3, 'size', '36', [1])],
    };
    expect(kept(split, split)).toEqual(['34']);
  });

  it('a renamed row keeps it; a row moved off size drops it', () => {
    const renamed: ChainSet = {
      ...proposed,
      classes: [row(0, 'size', '34', [0]), row(1, 'size', 'M', [1])],
    };
    expect(kept(renamed, renamed)).toEqual(['34', '36']);
    const off: ChainSet = {
      ...proposed,
      classes: [row(0, 'size', '34', [0]), row(1, 'ignore', null, [1])],
    };
    expect(kept(off, off)).toEqual(['34']);
  });
});
