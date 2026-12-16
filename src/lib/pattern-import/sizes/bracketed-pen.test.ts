import { describe, expect, it } from 'vitest';

import type { CrossSection } from '../chains/bundles';
import { scaledVecs, type Signature } from '../chains/motif';
import { bracketedPenRanks } from './bracketed-pen';

function pen(piece: number): Signature {
  const sig: Signature = {
    pieces: [piece, piece, piece],
    gaps: [1, 1, 1],
    backbone: {
      id: 1,
      widthMm: 0,
      strokeRgb: null,
      dash: null,
      layer: null,
      clip: null,
      fill: true,
    },
    decorPer10: { tick: 0, ring: 0, ringL: 0, dot: 1, dotL: 0 },
    vec: new Float64Array(),
    solid: false,
    declared: null,
    reliable: true,
    motif: null,
    beadHist: null,
    period: null,
  };
  sig.vec = scaledVecs(sig)[8];
  return sig;
}

function section(x: number, lanes: number[][]): CrossSection {
  return {
    at: { x, y: 0 },
    from: 2,
    turn: 0,
    lanes,
    orient: lanes.map(() => 1),
    offsets: lanes.map((_, i) => i - 1),
  };
}

const labels = ['S', 'M', 'L'];
const ranks = new Map([
  [3, 0],
  [4, 2],
]);
const legend = [
  { label: 'M', chain: 0 },
  { label: 'L', chain: 1 },
];
const sections = [section(2, [[3], [2], [4]]), section(7, [[4], [2], [3]])];
function run(scan = sections, target = pen(5), eligible = true) {
  return bracketedPenRanks(scan, ranks, labels, [pen(5), pen(11), target], legend, () => eligible);
}

describe('size from printed motif and immediate neighbours', () => {
  it('resolves both walks against the printed legend without changing the anchors', () => {
    expect([...run()]).toEqual([[2, 1]]);
    expect(ranks.has(2)).toBe(false);
  });

  it('retains the unresolved state if a section is partial or crosses a shared lane', () => {
    expect(run([...sections, section(12, [[2], [4]]), ...sections]).size).toBe(0);
    expect(run([...sections, section(12, [[3, 5], [2], [4]])]).size).toBe(0);
    expect(run(sections.slice(0, 1)).size).toBe(0);
  });

  it('requires compatible ink and keeps excluded lines out', () => {
    expect(run(sections, pen(11)).size).toBe(0);
    expect(run(sections, pen(5), false).size).toBe(0);
  });
});
