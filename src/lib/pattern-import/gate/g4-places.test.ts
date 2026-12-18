// G4 names one place per stretch of the cut over its limit, worst first (b9, 5 Dec). With one place
// per block a false far value on one edge hid a real one elsewhere: Harrington FP 38, 28.8 mm on
// the CF line (a stroke printed for several sizes) over a 1.6 mm corner. The limit and the
// measure are as before; only what is shown is complete.
import { describe, expect, it } from 'vitest';

import { PATIMPORT, type PtMm, type WriteJob } from '../types';
import { cardRules } from '../worker/card-rules';
import { overRuns } from './checks';
import { squareSpec, writeAndGate } from '.';

const pt = (x: number, y: number): PtMm => ({ x, y });
const square = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];

const g4Of = async (cut: PtMm[]) => {
  const piece = squareSpec();
  piece.sizes[0] = { ...piece.sizes[0], cut };
  const job: WriteJob = {
    techCardId: 0,
    scope: {
      scopeKey: 'probe',
      fabricPurpose: 'probe',
      bomLineKey: '',
      label: 'probe',
      isInterlining: false,
    },
    pieces: [piece],
    sizes: [{ token: 'M', sizeId: 1, name: 'm', sourceLabel: 'M', rank: 0 }],
    source: {
      files: [],
      scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
      sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
      sizeEncoding: 'single',
      variant: null,
    },
    generator: 'test',
    dialect: 'r2000',
  };
  const { report } = await writeAndGate(job, {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => [[...square, square[0]]],
    now: () => new Date(0),
    hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
  });
  return report.checks.find((c) => c.id === 'G4-hausdorff')!;
};

describe('G4: a place per stretch over the limit', () => {
  it('two deviations apart on one block: two places, the worse first', async () => {
    // a 6 mm bump on the bottom edge and a 2 mm one on the top edge
    const cut = [
      pt(0, 0),
      pt(45, 0),
      pt(50, -6),
      pt(55, 0),
      pt(100, 0),
      pt(100, 100),
      pt(55, 100),
      pt(50, 102),
      pt(45, 100),
      pt(0, 100),
    ];
    const g4 = await g4Of(cut);
    expect(g4.ok).toBe(false);
    const places = (g4.places ?? []).filter((p) => p.what === 'farthest point of the written line');
    expect(places).toHaveLength(2);
    expect(places[0].mm).toBeCloseTo(6, 0);
    expect(places[1].mm).toBeCloseTo(2, 0);
    expect(g4.note).toMatch(/2 places over/);
  });

  it('one deviation: one place, the note as before', async () => {
    const cut = [pt(0, 0), pt(45, 0), pt(50, -6), pt(55, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
    const g4 = await g4Of(cut);
    expect(g4.places?.filter((p) => p.what === 'farthest point of the written line')).toHaveLength(
      1,
    );
    expect(g4.note).not.toMatch(/places over/);
  });

  it('overRuns: a stretch across the ring’s seam is one; unmeasured samples break a stretch', () => {
    expect(overRuns([3, 0, 0, 2, -1, 4, 0, 5], 1)).toEqual([7, 5, 3]);
    expect(overRuns([0, 0, 0], 1)).toEqual([]);
    expect(overRuns([2, 3, 2], 1)).toEqual([1]);
  });
});
