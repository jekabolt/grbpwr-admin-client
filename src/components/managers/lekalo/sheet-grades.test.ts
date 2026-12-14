import { expect, it } from 'vitest';
import { anchorOf } from 'lib/seams/anchor';
import { runsOfPiece } from 'lib/seams/frame';
import { cardSchema, type LayerCard } from './sheet-layers';
import { registeredRanges, resolveSheetRuns } from './sheet-runs';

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

it('walks each side from its own bag corner to the next corner, only for a complete operation', () => {
  const panels = [panel('a', 150), panel('b', 150), panel('c', 72), panel('d', 72)];
  for (const p of panels.slice(2)) p.contour[2]!.x = 112;
  const base = resolveSheetRuns(blank, panels, 'base');
  const anchor = (key: string, length: number, from = 0, to = 1) => {
    const piece = base.byKey.get(key)!;
    const run = runsOfPiece(piece).find((r) => Math.abs(r.lenMm - length) < 1e-5)!;
    const a = anchorOf(piece, run, base.grainDeg.get(key));
    return {
      piece_line_key: key,
      samples: a.samples.map(([u, v]) => ({ u, v })),
      len_mm: a.lenMm,
      range_from: from,
      range_to: to,
      edge_hint: a.edgeHint,
      contour_sig: a.contourSig,
      notches: a.notches,
      turn_deg: a.turnDeg,
      perim_share: a.perimShare,
    };
  };
  const join = (seam_key: string, a: ReturnType<typeof anchor>, b: ReturnType<typeof anchor>) => ({
    seam_key,
    side_a: [a],
    side_b: [b],
    kind: 'partial',
    status: 'confirmed',
    direction: 'same',
  });
  const step = (operationNumber: number, ...seamKeys: string[]) => ({
    operationNumber,
    operationType: 'sew',
    seamKeys,
  });
  const example = () =>
    cardSchema.parse({
      ...blank,
      operations: [step(1, 'l', 'r'), step(2, 'base', 'side')],
      seams: [
        join('l', anchor('a', 150, 0.6), anchor('c', 72, 0.2)),
        join('r', anchor('b', 150, 0.6), anchor('d', 72, 0.201)),
        { ...join('base', anchor('c', 100), anchor('d', 100)), kind: 'edge' },
        {
          ...join('side', anchor('a', 150, 0.005, 0.51), anchor('b', 150, 0, 0.5)),
          afterPocket: 'base',
        },
      ],
    });
  function walk(card: LayerCard) {
    const runs = resolveSheetRuns(card, panels, 'base');
    const row = runs.applied.find((s) => s.seam.seamKey === 'side')!;
    const adjust = registeredRanges(runs, card, ['base'], 'base', (key) =>
      panels.find((p) => p.key === key),
    );
    return [adjust(row.a[0]!).anchor.range, adjust(row.b[0]!).anchor.range];
  }
  const [a, b] = walk(example());
  expect(a![0]).toBe(0);
  expect(a![1] * 150).toBeCloseTo(90 - 72 * 0.2, 6);
  expect(b![1] * 150).toBeCloseTo(90 - 72 * 0.201, 6);
  for (const change of [
    (c: LayerCard) => {
      c.seams[0]!.review = true;
    },
    (c: LayerCard) => {
      c.seams[3]!.afterPocket = undefined;
    },
    (c: LayerCard) => {
      c.operations[1]!.seamKeys = ['side'];
    },
    (c: LayerCard) => {
      c.seams[1]!.side_b[0]!.range_from = 0.25;
    },
  ]) {
    const card = example();
    change(card);
    expect(walk(card)).toEqual([
      [0.005, 0.51],
      [0, 0.5],
    ]);
  }
});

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
