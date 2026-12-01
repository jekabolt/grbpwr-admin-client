import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceFamily, Sheet, SizeRun } from '../../types';
import { samples } from '../guard/geometry';
import { selectPrintedContours } from './select';

const bbox = { minX: 20, minY: 20, maxX: 80, maxY: 60 };
const pts = [
  { x: 20, y: 20 },
  { x: 80, y: 20 },
  { x: 80, y: 60 },
  { x: 20, y: 60 },
];
const sheet: Sheet = {
  id: 0,
  poses: [
    {
      file: '0',
      page: 0,
      widthMm: 100,
      heightMm: 100,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
  ],
  pairs: [],
  bbox,
  missing: [],
  paths: [],
  texts: [],
  rasters: [],
  styles: [],
  warnings: [],
};
const cls = {
  id: 0,
  role: 'size' as const,
  sizeLabel: 'S',
  chains: [0],
  evidence: [],
  confidence: 1,
  totalLengthMm: 200,
};
const set: ChainSet = {
  chains: [{ id: 0, pts, closed: true, style: 0, ranges: [], lengthMm: 200, motif: null }],
  classes: [cls],
  bundles: [],
  orphans: [],
  warnings: [],
  printedInk: [{ classId: 0, lines: [samples(pts, 2, true)] }],
};
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [{ rank: 0, classId: 0, file: null, label: 'S' }],
};
const base: PieceCandidate = {
  seed: 0,
  rank: 0,
  outer: pts,
  walls: [0],
  inside: [],
  textsInside: [],
  outcome: 'closed',
  areaMm2: 2400,
  bbox,
  sourceCoverage: 1,
  p95Mm: 0,
  guard: { status: 'ready', issues: [] },
};
const families: PieceFamily[] = [{ seed: 0, monotone: true, candidates: [base] }];
describe('selecting the printed outline', () => {
  it('prefers a ready assembly even if fill was ready, with metrics on the selected ring', () => {
    const [f] = selectPrintedContours(families, sheet, set, run, [], [], 0.3, () => {});
    expect(f.candidates[0]).toMatchObject({
      contourSource: 'printed-marks',
      guard: { status: 'ready' },
      walls: [0],
      sourceCoverage: 1,
    });
    expect(f.candidates[0].areaMm2).toBeCloseTo(2400, 0);
    expect(base.outer).toBe(pts);
  });
  it('keeps the existing candidate if assembly is unjudged or the operator edited the piece', () => {
    const offSheet = { ...sheet, poses: [] };
    expect(selectPrintedContours(families, offSheet, set, run, [], [], 0.3, () => {})[0]).toBe(
      families[0],
    );
    expect(
      selectPrintedContours(
        families,
        sheet,
        set,
        run,
        [],
        [{ kind: 'reseed', seed: 0, at: pts[0] }],
        0.3,
        () => {},
      )[0],
    ).toBe(families[0]);
  });
});
