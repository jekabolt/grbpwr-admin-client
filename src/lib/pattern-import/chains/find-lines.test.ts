// (iii) A shared-line edit names its line by the LINEFIX key: found exactly, else the one near line,
// else stale — never another line (`findLines`, the rule `assignChains` uses).
import { describe, expect, it } from 'vitest';

import type { Chain, ChainSet, Style } from '../types';
import { findLines, lineKeys } from './assign';

const style = {
  id: 0,
  strokeRgb: [0, 0, 0],
  widthMm: 0.3,
  dash: null,
  fill: null,
} as unknown as Style;
const chain = (id: number, x: number, len = 100): Chain => ({
  id,
  pts: [
    { x, y: 0 },
    { x, y: len },
  ],
  closed: false,
  ranges: [],
  motif: null,
  style: 0,
  lengthMm: len,
});
const setOf = (chains: Chain[]): ChainSet => ({
  chains,
  classes: [],
  bundles: [],
  orphans: [],
  warnings: [],
});

describe('a shared line found by its key', () => {
  const set = setOf([chain(0, 0), chain(1, 10)]);
  const key = lineKeys(set, [style], undefined, 0)[1].key;

  it('exact on the same read', () => {
    const [r] = findLines(set, [style], undefined, 0, 0, [key]);
    expect(r.found).toEqual({ ids: [1], via: 'exact' });
  });

  it('near after a re-read moved the line by a fraction of a mm', () => {
    const moved = setOf([chain(0, 0), chain(1, 10.6)]);
    const [r] = findLines(moved, [style], undefined, 0, 0, [key]);
    expect(r.found).toEqual({ ids: [1], via: 'near' });
  });

  it('gone: stale, never handed to another line', () => {
    const gone = setOf([chain(0, 0), chain(1, 40)]);
    const [r] = findLines(gone, [style], undefined, 0, 0, [key]);
    expect('why' in r.found && r.found.why).toBe('gone');
  });
});
