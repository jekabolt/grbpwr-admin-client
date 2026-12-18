// MDF110 Gladiolus, 7 Dec (b9): a piece's printed label («D E Z …») was read as 12 drills and 13
// internal lines, written to the DXF and counted inside by G28. «ignore this line» only took the
// chain out of the walls. Now an ignored chain is no piece's content: no mark binds to it, G28 does
// not count it, the size records how many lines the operator ignored; undo (the edit gone) returns it.
import { describe, expect, it } from 'vitest';

import { ignoredChains } from '../pieces/operator';
import { proposeSizeMap } from '../sizes/map';
import type { ChainSet, PieceCandidate, PtMm, Sheet, SizeRun } from '../types';
import { buildPieceSpecsDetailed } from './build';

const pt = (x: number, y: number): PtMm => ({ x, y });
const bbox = { minX: 0, minY: 0, maxX: 200, maxY: 200 };
const ring = [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)];
const sheet: Sheet = {
  id: 0,
  poses: [
    {
      file: '0',
      page: 0,
      widthMm: 300,
      heightMm: 300,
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
// chain 0: the outline; chain 1: a letter of the label (a small closed shape), in an internal class
const letter = [pt(100, 100), pt(104, 100), pt(104, 106), pt(100, 106), pt(100, 100)];
const set: ChainSet = {
  chains: [
    { id: 0, pts: ring, closed: true, style: 0, ranges: [], lengthMm: 800, motif: null },
    {
      id: 1,
      pts: letter,
      closed: true,
      style: 1,
      ranges: [{ path: 7, from: 0, to: 1 }],
      lengthMm: 20,
      motif: null,
    },
  ],
  classes: [
    {
      id: 0,
      role: 'size',
      sizeLabel: 'S',
      chains: [0],
      evidence: [],
      confidence: 1,
      totalLengthMm: 800,
    },
    { id: 1, role: 'internal', chains: [1], evidence: [], confidence: 1, totalLengthMm: 20 },
  ],
  bundles: [],
  orphans: [],
  warnings: [],
} as unknown as ChainSet;
const run: SizeRun = {
  encoding: 'single',
  evidence: [],
  sizes: [{ rank: 0, classId: 0, file: null, label: 'S' }],
} as unknown as SizeRun;
const cand: PieceCandidate = {
  seed: 0,
  rank: 0,
  outer: ring,
  walls: [0],
  inside: [1],
  textsInside: [],
  outcome: 'closed',
  areaMm2: 40000,
  bbox,
  sourceCoverage: 1,
  p95Mm: 0,
  guard: { status: 'ready', issues: [] },
};
const build = (ignored?: number[], removedMarkChains?: number[]) =>
  buildPieceSpecsDetailed({
    families: [{ seed: 0, monotone: true, candidates: [cand] }],
    sheet,
    set,
    run,
    sizeMap: proposeSizeMap(run, [{ name: 'S', token: 'S', sizeId: 1, rank: 0 }]),
    fileAllowance: { meaning: 'cut', allowanceMm: 10, origin: 'operator', evidence: [] },
    pieceOverrides: {
      0: {
        removedMarkChains,
        code: 'BP',
        mods: [],
        displayName: 'Back',
        nameOrigin: 'operator',
        piecesPerGarment: 1,
        unfoldedFold: false,
        pairHand: null,
      },
    },
    operatorGrain: { 0: { a: pt(50, 20), b: pt(50, 180) } },
    ...(ignored ? { ignoredChains: ignored } : {}),
  });
const marks = (d: ReturnType<typeof build>) => {
  const z = d.output.pieces[0].sizes[0];
  return z.drills.length + z.internal.length;
};

describe('«ignore this line» takes a chain off the marks, G28 inside and the DXF', () => {
  it('the last word per chain: ignore adds, follow-this-line takes it back', () => {
    expect(ignoredChains([{ kind: 'ignore-line', chain: 1 }])).toEqual([1]);
    expect(
      ignoredChains([
        { kind: 'ignore-line', chain: 1 },
        { kind: 'set-wall', chain: 1, rank: 0 },
      ]),
    ).toEqual([]);
  });

  it('removing a label in Details leaves the cut intact and excludes the mark from G28', () => {
    const before = build();
    const after = build(undefined, [1]);
    const piece = after.output.pieces[0];
    expect(piece.sizes[0].cut).toEqual(before.output.pieces[0].sizes[0].cut);
    expect(marks(before)).toBeGreaterThan(0);
    expect(marks(after)).toBe(0);
    expect(after.carryOf(piece.identity, 0)).toBeUndefined();
    expect(piece.sizes[0].ignoredByOperator).toBe(1);
  });

  it('a letter read as a mark: ignored, no mark, not inside, counted on the size', () => {
    const before = build();
    expect(marks(before)).toBeGreaterThan(0);
    const id = before.output.pieces[0].identity;
    expect(before.carryOf(id, 0)?.inside).toBe(1);
    const after = build([1]);
    expect(marks(after)).toBe(0);
    expect(after.carryOf(id, 0)).toBeUndefined(); // nothing inside to carry
    expect(after.output.pieces[0].sizes[0].ignoredByOperator).toBe(1);
    // undo: the edit gone, the input has no ignored chain — the mark is back
    expect(marks(build([]))).toBe(marks(before));
  });
});
