// Harrington, 5 Dec (b9, fix 1): a ring the operator set was «not measured against the print» —
// G3 and G4 had no walls for it — so «Accept current outline» took any outline out of both
// measuring checks (a 2 mm spur, a zigzag, a 28 mm run on another size's line all passed silent).
// Now the ring is measured against the print of its own size it runs on (`ringWalls`, the
// calculation a printed ring gets); a ring with no print of its size under it is the operator's to
// confirm on the piece. Gate only: what is written does not change.
import { describe, expect, it } from 'vitest';

import { ringWalls } from '../pieces/ink-contour/select';
import { buildPieceSpecsDetailed } from '../semantics/build';
import { proposeSizeMap } from '../sizes/map';
import {
  PATIMPORT,
  type ChainSet,
  type PieceCandidate,
  type PtMm,
  type Sheet,
  type SizeRun,
  type WriteJob,
} from '../types';
import { cardRules } from '../worker/card-rules';
import { confirmableBlocks } from './confirm';
import { squareSpec, writeAndGate } from '.';

const pt = (x: number, y: number): PtMm => ({ x, y });
const bbox = { minX: 20, minY: 20, maxX: 80, maxY: 60 };
const ring = [pt(20, 20), pt(80, 20), pt(80, 60), pt(20, 60)];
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
const sizeClass = (id: number, label: string, chains: number[]) => ({
  id,
  role: 'size' as const,
  sizeLabel: label,
  chains,
  evidence: [],
  confidence: 1,
  totalLengthMm: 100,
});
// chain 0: size S's printed outline; chain 1: size M's, 5 mm outside it
const set = (ownClass: 'S' | 'none'): ChainSet => ({
  chains: [
    { id: 0, pts: ring, closed: true, style: 0, ranges: [], lengthMm: 200, motif: null },
    {
      id: 1,
      pts: [pt(15, 15), pt(85, 15), pt(85, 65), pt(15, 65)],
      closed: true,
      style: 0,
      ranges: [],
      lengthMm: 240,
      motif: null,
    },
  ],
  classes: [sizeClass(0, 'S', ownClass === 'S' ? [0] : []), sizeClass(1, 'M', [1])],
  bundles: [],
  orphans: [],
  warnings: [],
});
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [
    { rank: 0, classId: 0, file: null, label: 'S' },
    { rank: 1, classId: 1, file: null, label: 'M' },
  ],
};
// the operator's ring: the printed outline with its bottom edge pushed 3 mm out at the middle
const spurred = [pt(20, 20), pt(50, 17), pt(80, 20), pt(80, 60), pt(20, 60)];
const operatorCand: PieceCandidate = {
  seed: 0,
  rank: 0,
  outer: ring,
  operatorCorner: spurred,
  ringOrigin: 'ring',
  walls: [0],
  inside: [],
  textsInside: [],
  outcome: 'closed',
  areaMm2: 2400,
  bbox,
  sourceCoverage: 1,
  p95Mm: 0,
  guard: { status: 'held', issues: [] },
};
const build = (s: ChainSet, candidate = operatorCand) =>
  buildPieceSpecsDetailed({
    families: [{ seed: 0, monotone: true, candidates: [candidate] }],
    sheet,
    set: s,
    run,
    sizeMap: proposeSizeMap(
      run,
      run.sizes.map((z) => ({ name: z.label, token: z.label, sizeId: z.rank + 1, rank: z.rank })),
    ),
    fileAllowance: { meaning: 'cut', allowanceMm: 10, origin: 'operator', evidence: [] },
    pieceOverrides: {
      0: {
        code: 'WB',
        mods: [],
        displayName: 'Waistband',
        nameOrigin: 'operator',
        piecesPerGarment: 1,
        unfoldedFold: false,
        pairHand: null,
      },
    },
    operatorGrain: { 0: { a: pt(30, 40), b: pt(70, 40) } },
  });

const job = (cut: PtMm[], unconfirmed?: boolean): WriteJob => {
  const piece = squareSpec();
  piece.sizes[0] = {
    ...piece.sizes[0],
    cut,
    ...(unconfirmed ? { unconfirmed: { by: 'operator' as const } } : {}),
  };
  return {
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
};
const square = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
const gate = async (cut: PtMm[], walls: PtMm[][] | undefined, unconfirmed = true) =>
  (
    await writeAndGate(job(cut, unconfirmed), {
      rules: cardRules,
      sizeTokens: new Set(['M']),
      wallsOf: () => walls,
      now: () => new Date(0),
      hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
    })
  ).report.checks.find((c) => c.id === 'G4-hausdorff')!;

describe('a ring the operator set is measured against the print of its own size', () => {
  it('ringWalls: the own-size chain the ring runs on; none when its size has no print there', () => {
    expect(ringWalls(spurred, set('S'), 0, PATIMPORT.snapMm)).toEqual([0]);
    // another size's chain 5 mm away is never this ring's wall
    expect(ringWalls(spurred, set('none'), 0, PATIMPORT.snapMm)).toEqual([]);
  });

  it('the build: wallsOf gives the operator ring its own print; what is written does not change', () => {
    const measured = build(set('S'));
    const bare = build(set('none'));
    expect(measured.output.blocked).toEqual([]);
    const identity = measured.output.pieces[0].identity;
    expect(measured.wallsOf(identity, 0)).toHaveLength(1);
    expect(bare.wallsOf(identity, 0)).toBeUndefined();
    // the guard: notches, features, allowance, content and the cut are the same either way
    expect(measured.output).toEqual(bare.output);
  });

  it('measures a system-accepted assembly against its own size even when fill walls belong to the neighbour', () => {
    const candidate: PieceCandidate = {
      ...operatorCand,
      operatorCorner: undefined,
      outer: spurred,
      walls: [1],
      guard: { status: 'ready', issues: [] },
      systemAccepted: {
        key: 'proof',
        shownKey: 'shown',
        sources: [],
        deviation: 0,
        guard: operatorCand.guard!,
      },
    };
    const manual = build(set('S'));
    const system = build(set('S'), candidate);
    const bare = build(set('none'), candidate);
    const identity = manual.output.pieces[0].identity;
    expect(system.wallsOf(identity, 0)).toEqual(manual.wallsOf(identity, 0));
    expect(bare.wallsOf(identity, 0)).toBeUndefined();
  });

  it('G4 names a 3 mm spur on a straight edge over the print, with its place', async () => {
    const spur = [pt(0, 0), pt(49, 0), pt(50, -3), pt(51, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
    const g4 = await gate(spur, [[...square, square[0]]]);
    expect(g4.ok).toBe(false);
    expect(g4.severity).toBe('block');
    const place = g4.places?.find((p) => p.what === 'farthest point of the written line');
    expect(place?.mm).toBeCloseTo(3, 0);
    expect(g4.note).not.toMatch(/not measured against the print/);
  });

  it('the same ring exactly on the print passes', async () => {
    const g4 = await gate(square, [[...square, square[0]]]);
    expect(g4.ok).toBe(true);
  });

  it('no print of its size under the ring: to confirm on the piece, not a header warning', async () => {
    const g4 = await gate(square, undefined);
    expect(g4.ok).toBe(false);
    expect(g4.severity).toBe('block');
    expect(g4.note).toMatch(/set by the operator — not measured against the print/);
    expect(confirmableBlocks(g4)).toEqual(g4.blocks);
    // a block with no source walls that no one set stays a warning, as before
    const plain = await gate(square, undefined, false);
    expect(plain.severity).toBe('warn');
  });
});
