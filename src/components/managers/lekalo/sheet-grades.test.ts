import { expect, it } from 'vitest';
import { anchorOf } from 'lib/seams/anchor';
import { runsOfPiece } from 'lib/seams/frame';
import { cardSchema, type LayerCard } from './sheet-layers';
import { resolveSheetRuns } from './sheet-runs';

const blank: LayerCard = { sheets: [], pieces: [], operations: [], seams: [] };
const panel = (key: string, width: number) => ({
  key,
  grain: 90,
  notches: [],
  contour: [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: 200, y: 100 },
    { x: 0, y: 100 },
  ],
});
const source = [panel('a', 150), panel('b', 150)];
const target = [panel('a', 160), panel('b', 160)];
const read = (key: string) => source.find((p) => p.key === key);
const grades = { sizes: ['base', 'large'], read };
function sample() {
  const base = resolveSheetRuns(blank, source, 'base');
  const end = (key: string) => {
    const piece = base.byKey.get(key)!;
    const run = runsOfPiece(piece).find((r) => Math.abs(r.lenMm - 150) < 1e-5)!;
    const a = anchorOf(piece, run, base.grainDeg.get(key));
    return {
      piece_line_key: key,
      samples: a.samples.map(([u, v]) => ({ u, v })),
      len_mm: a.lenMm,
      range_from: 0,
      range_to: 1,
      edge_hint: a.edgeHint,
      contour_sig: a.contourSig,
      notches: a.notches,
      turn_deg: a.turnDeg,
      perim_share: a.perimShare,
    };
  };
  return cardSchema.parse({
    ...blank,
    seams: [
      {
        seam_key: 'join',
        kind: 'edge',
        status: 'confirmed',
        direction: 'reversed',
        side_a: [end('a')],
        side_b: [end('b')],
      },
    ],
  });
}

it('recovers both changed edges from one source grade and walks the target', () => {
  const card = sample();
  expect(resolveSheetRuns(card, target, 'large').stale[0]?.reason).toBe('geometry');
  const result = resolveSheetRuns(card, target, 'large', grades);
  const match = result.applied[0]!;
  expect(match.a[0]?.how).toBe('topology');
  expect(match.b[0]?.how).toBe('topology');
  expect(match.a[0]?.lenMm).toBeCloseTo(160);
  expect(match.b[0]?.lenMm).toBeCloseTo(160);
  expect(card.seams[0]!.side_a[0]!.len_mm).toBe(150);
});

it('requires explicit local approval for stale rows and respects review', () => {
  const card = sample(),
    row = card.seams[0]!;
  row.stale = true;
  expect(resolveSheetRuns(card, target, 'large', grades).applied).toEqual([]);
  row.fitting = 'verify';
  expect([...resolveSheetRuns(card, target, 'large', grades).verified]).toEqual(['join']);
  row.review = true;
  expect(resolveSheetRuns(card, target, 'large', grades).applied).toEqual([]);
  expect(row.stale).toBe(true);
});

it('rejects ties, missing partners, changed samples, changed marks, partial paths and length drift', () => {
  const card = sample();
  const resolve = (data = card) => resolveSheetRuns(data, target, 'large', grades).applied;
  expect(
    resolveSheetRuns(card, target, 'large', { ...grades, sizes: [...grades.sizes, 'copy'] })
      .applied,
  ).toEqual([]);
  expect(
    resolveSheetRuns(card, target, 'large', {
      ...grades,
      read: (key) => (key === 'a' ? read(key) : undefined),
    }).applied,
  ).toEqual([]);
  expect(
    resolveSheetRuns(card, [panel('a', 160), panel('b', 150)], 'large', grades).applied,
  ).toEqual([]);
  const changed = sample();
  changed.seams[0]!.side_b[0]!.samples[1]!.u += 0.001;
  expect(resolve(changed)).toEqual([]);
  const marked = sample();
  marked.seams[0]!.side_b[0]!.notches++;
  expect(resolve(marked)).toEqual([]);
  const partial = sample();
  partial.seams[0]!.side_a[0]!.range_to = 0.5;
  expect(resolve(partial)).toEqual([]);
});
