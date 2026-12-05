// Stage 2 item 4 (b9, 5 Dec, decision (а)): a seam derived from the cut that came out one simple
// loop but off its parallel is written as it came out, marked SEAM LINE UNVERIFIED on the piece, and
// confirmed by the operator on the check step — G6 asks with the distance and the place. A seam with
// a loop or a self-crossing is a fact: nothing to confirm. A changed cut or seam asks again.
import { describe, expect, it } from 'vitest';

import { offsetContour } from '../semantics/offset';
import {
  PATIMPORT,
  type CheckConfirmation,
  type OffsetReport,
  type PtMm,
  type WriteJob,
} from '../types';
import { cardRules } from '../worker/card-rules';
import { SEAM_UNVERIFIED_WORD } from '../write/drawn';
import { confirmableBlocks, confirmationOf, piecesToConfirm } from './confirm';
import { SEAM_OFF_CUT } from './checks';
import { squareSpec, writeAndGate } from '.';

const pt = (x: number, y: number): PtMm => ({ x, y });
const square = (o: number, s: number) => [pt(o, o), pt(o + s, o), pt(o + s, o + s), pt(o, o + s)];
// the seam of the 100 mm square at 10 mm, its right side 0.6 mm too far out
const offSeam = [pt(10, 10), pt(90.6, 10), pt(90.6, 90), pt(10, 90)];

const devReport = (over: Partial<OffsetReport> = {}): OffsetReport => ({
  ok: false,
  loops: 1,
  selfIntersects: false,
  hullRatio: 1,
  maxDeviationMm: 0.6,
  worstAt: pt(90.6, 50),
  reason: 'deviation 0.600 mm from a true parallel',
  onlyDeviation: true,
  ...over,
});

function job(
  over: {
    cut?: PtMm[];
    seam?: PtMm[];
    report?: OffsetReport;
    unverified?: boolean;
    confirmations?: CheckConfirmation[];
  } = {},
): WriteJob {
  const piece = squareSpec();
  const s = piece.sizes[0];
  piece.sizes[0] = {
    ...s,
    ...(over.cut ? { cut: over.cut } : {}),
    seam: over.seam ?? offSeam,
    offset: over.report ?? devReport(),
    ...(over.unverified === false ? {} : { seamUnverified: { maxDeviationMm: 0.6 } }),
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
    ...(over.confirmations ? { confirmations: over.confirmations } : {}),
  };
}

const gate = (j: WriteJob) =>
  writeAndGate(j, {
    rules: cardRules,
    sizeTokens: new Set(['M']),
    wallsOf: () => [[...square(0, 100), pt(0, 0)]],
    now: () => new Date(0),
    hausdorffP95Mm: PATIMPORT.hausdorffP95VectorMm,
  });

const g6Of = (r: Awaited<ReturnType<typeof gate>>) =>
  r.report.checks.find((c) => c.id === 'G6-offset' && c.severity === 'block') ??
  r.report.checks.find((c) => c.id === 'G6-offset')!;

/** The operator's one click on the piece row of the check step. */
const confirmRow = (r: Awaited<ReturnType<typeof gate>>) => {
  const rows = piecesToConfirm(r.report.checks, () => 'SQ');
  expect(rows).toHaveLength(1);
  return confirmationOf(rows[0], new Date('2026-12-05T00:00:00Z'));
};

describe('stage 2 item 4: a seam off its parallel is confirmed on the check step', () => {
  it('0.6 mm off: to confirm, with the distance and the place; confirmed, the gate passes', async () => {
    const first = await gate(job());
    const g6 = g6Of(first);
    expect(g6.ok).toBe(false);
    expect(g6.toConfirm?.map((b) => b.block)).toEqual(g6.blocks);
    expect(g6.note).toMatch(/seam line off the cut by up to 0\.60 mm/);
    const place = g6.places?.find((p) => p.what === SEAM_OFF_CUT);
    expect(place?.mm).toBe(0.6);
    expect(place?.at[0]).toBeCloseTo(90.6, 0);
    expect(first.report.passed).toBe(false);

    const c = confirmRow(first);
    expect(c.checks).toContain('G6-offset');
    const second = await gate(job({ confirmations: [c] }));
    const g6b = second.report.checks.filter((x) => x.id === 'G6-offset');
    expect(g6b.every((x) => x.ok || x.severity === 'warn')).toBe(true);
    expect(second.report.passed).toBe(true);
    // the piece says it, the manifest keeps the size and the distance, the journal the confirmation
    expect(second.dxfText).toContain(SEAM_UNVERIFIED_WORD);
    const block = second.detail.manifest.blocks[0];
    expect(block.seamUnverified).toEqual({ maxDeviationMm: 0.6 });
    expect(block.hasSeam).toBe(true);
    expect(second.detail.manifest.confirmations).toEqual([c]);
    // G1 and G27 see the block as any other
    for (const id of ['G1-roundtrip', 'G27-simple-cut'] as const)
      expect(second.report.checks.find((x) => x.id === id)?.ok).toBe(true);
  });

  it('a changed cut, or a changed seam, takes the confirmation off', async () => {
    const c = confirmRow(await gate(job()));
    const movedCut = [pt(0, 0), pt(100, 0), pt(100, 100.5), pt(0, 100.5)];
    const a = g6Of(await gate(job({ cut: movedCut, confirmations: [c] })));
    expect(a.severity).toBe('block');
    expect(a.toConfirm?.length).toBe(1);
    const movedSeam = [pt(10, 10), pt(90.7, 10), pt(90.7, 90), pt(10, 90)];
    const b = g6Of(await gate(job({ seam: movedSeam, confirmations: [c] })));
    expect(b.severity).toBe('block');
    expect(b.confirmed).toBeUndefined();
    expect(b.toConfirm?.length).toBe(1);
  });

  it('a seam with a self-crossing is a fact: nothing to confirm, even if marked', async () => {
    const r = g6Of(
      await gate(job({ report: devReport({ selfIntersects: true, onlyDeviation: undefined }) })),
    );
    expect(r.ok).toBe(false);
    expect(confirmableBlocks(r)).toEqual([]);
    expect(r.toConfirm).toBeUndefined();
  });

  it('a seam off its parallel the session did not mark is a fact as before', async () => {
    const r = g6Of(await gate(job({ unverified: false })));
    expect(r.ok).toBe(false);
    expect(confirmableBlocks(r)).toEqual([]);
  });

  it('the offset itself: a loop is never «only the distance»', () => {
    // a 2 mm deep, 1 mm wide slot: a 10 mm inward offset splits the outline
    const slot = [
      pt(0, 0),
      pt(100, 0),
      pt(100, 100),
      pt(50.5, 100),
      pt(50.5, 2),
      pt(49.5, 2),
      pt(49.5, 100),
      pt(0, 100),
    ];
    const r = offsetContour(slot, -10).report;
    expect(r.ok).toBe(false);
    expect(r.onlyDeviation).toBeUndefined();
    expect(offsetContour(square(0, 100), -10).report.onlyDeviation).toBeUndefined();
  });
});
