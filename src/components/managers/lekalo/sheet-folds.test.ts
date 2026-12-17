import { expect, it } from 'vitest';
import { anchorOf } from 'lib/seams/anchor';
import { runsOfPiece } from 'lib/seams/frame';
import type { ShirtFixture } from './fixture';
import { cardSchema, type LayerCard } from './sheet-layers';
import { resolveSheetRuns } from './sheet-runs';
import { exactFoldAxis, sheetFolds, turnTraversal } from './sheet-folds';

const line = (y: number) => ({
  pts: [
    { x: 0, y },
    { x: 60, y },
    { x: 120, y },
  ],
});

it('requires a unique straight line from one sewing endpoint to the other', () => {
  const match = (...lines: ReturnType<typeof line>[]) => exactFoldAxis(lines, [120, 10], [0, 10]);
  const full = line(10);
  expect(match(line(8), full)).toBe(full);
  expect(match(full, full)).toBeUndefined();
  expect(match({ pts: full.pts.slice(1) })).toBeUndefined();
  expect(match({ pts: [full.pts[0]!, { x: 60, y: 10.1 }, full.pts[2]!] })).toBeUndefined();
  expect(match({ pts: [full.pts[0]!, full.pts[1]!, ...full.pts] })).toBeUndefined();
  expect(match(line(11))).toBeUndefined();
});

it('rechecks all requested turns on a panel together without changing the saved fold', () => {
  const blank: LayerCard = { sheets: [], pieces: [], operations: [], seams: [] };
  const contour = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 80 },
    { x: 0, y: 80 },
  ];
  const runs = resolveSheetRuns(blank, [{ key: 'p', contour, grain: 90, notches: [] }], 'base');
  const piece = runs.byKey.get('p')!;
  const edge = runsOfPiece(piece)
    .map((r) => anchorOf(piece, r, runs.grainDeg.get('p')))
    .find((r) => r.samples.every(([, y]) => y === 0))!;
  const panel = {
    pieceId: 'front',
    cameraMm: { minX: 0, minY: 0, maxX: 120, maxY: 80 },
  } as ShirtFixture['pieces'][number];
  const panels = new Map([['p', panel]]);
  const rows = [2, 1].map((seq) => ({
    foldKey: 'turn-' + seq,
    pieceLineKey: 'p',
    kind: 'TECH_CARD_PIECE_FOLD_KIND_INWARD',
    source: 'TECH_CARD_PIECE_FOLD_SOURCE_DXF',
    stale: true,
    seq,
    offsetMm: seq * 10,
    edgeHint: edge.edgeHint,
    edgeSamples: edge.samples.map(([u, v]) => ({ u, v })),
    contourSig: edge.contourSig,
    line: [
      { u: 0, v: seq / 8 },
      { u: 1, v: seq / 8 },
    ],
    flipAt: { u: 0.5, v: 0.01 },
  }));
  const keys = rows.map((r) => r.foldKey);
  const card = cardSchema.parse({
    ...blank,
    operations: [{ operationNumber: 1, operationType: 'turn', foldKeys: keys }],
    pieceFolds: rows,
    verifyFoldKeys: keys,
  });
  const result = (c: LayerCard, lines = [line(10), line(20)]) =>
    sheetFolds(c, panels, runs, () => lines).marks;
  expect(result(card).map((row) => row.id)).toEqual(['turn-2', 'turn-1']);
  expect(result({ ...card, operations: [] })).toEqual([]);
  expect(result({ ...card, verifyFoldKeys: undefined })).toEqual([]);
  expect(result({ ...card, verifyFoldKeys: ['turn-2'] })).toEqual([]);
  expect(result(card, [line(10)])).toEqual([]);
  expect(result(card, [line(10), line(20), line(20)])).toEqual([]);
  expect(card.pieceFolds!.every((row) => row.stale)).toBe(true);
});

it('walks outwards from the fixed strip independently of digitizing direction', () => {
  const axis = (y: number, side: 1 | -1, backwards = false) => ({
    a: [backwards ? 100 : 0, y] as const,
    b: [backwards ? 0 : 100, y] as const,
    side,
    y,
  });
  const raw = [axis(42, -1, true), axis(5, -1), axis(32, 1), axis(20, 1, true)];
  expect(turnTraversal(raw)?.map((v) => v.y)).toEqual([32, 20, 42, 5]);
  expect(raw.map((v) => v.y)).toEqual([42, 5, 32, 20]);
  expect(turnTraversal([axis(8, 1), axis(11, -1)])).toBeUndefined();
  expect(turnTraversal([raw[0]!, raw[0]!])).toBeUndefined();
  expect(turnTraversal([axis(1, -1), { ...axis(6, 1), b: [100, 8] as const }])).toBeUndefined();
});
