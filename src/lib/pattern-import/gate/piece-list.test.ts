import { expect, it } from 'vitest';
import { listedSheetLabels, readPieceList, pieceShortfall } from './piece-list';

const item = (text: string, x: number, y: number) => ({
  text,
  anchor: { x, y },
  fontSizeMm: 10,
  rotationDeg: 0,
});
const rows = [
  item('Pattern pieces', 0, 120),
  item('A', 0, 90),
  item('B', 0, 50),
  item('Back', 24, 56),
  item('Front', 24, 96),
  item('Fabric - cut 2 mirrored', 24, 84),
  item('Fabric - cut 1 on fold', 24, 44),
  item('A', 100, 10),
  item('B', 200, 10),
];

it('reads spatial rows once despite repeated drawing labels and fabric counts', () => {
  expect(readPieceList([rows])?.size).toBe(2);
  expect(readPieceList([[...rows, item('Lining - cut 2', 24, 72)]])?.size).toBe(2);
});
it('abstains on missing evidence, mixed lists and ambiguous labels', () => {
  expect(readPieceList([rows.slice(1)])).toBeUndefined();
  expect(readPieceList([rows.slice(0, 6)])).toBeUndefined();
  expect(readPieceList([rows, rows])).toBeUndefined();
  expect(readPieceList([[...rows, item('C', 0, 70)]])).toBeUndefined();
});
it('counts distinct original pieces across scopes, including both halves only once', () => {
  expect(pieceShortfall(2, [[3, 3], [3]])).toEqual({ expected: 2, exported: 1 });
  expect(
    pieceShortfall(2, [
      [3, 3],
      [5, 3],
    ]),
  ).toBeUndefined();
  expect(pieceShortfall(undefined, [[3]])).toBeUndefined();
});

it('only recovers a unique matching label held for sheet area', () => {
  const list = readPieceList([rows]);
  const a = { id: 1, text: { text: 'A - FRONT' } };
  const b = { id: 2, text: { text: 'B - BACK' } };
  const held = [
    { reason: 'sheet', seed: { id: 1 }, box: { minX: 0, maxX: 50, minY: 0, maxY: 50 } },
  ];
  expect(listedSheetLabels(list, [a, b], held, [])).toEqual(new Set([1]));
  expect(listedSheetLabels(list, [{ ...a, text: { text: 'A - BACK' } }, b], held, []).size).toBe(0);
  expect(listedSheetLabels(list, [a, { ...a, id: 3 }], held, []).size).toBe(0);
  expect(listedSheetLabels(list, [a], [], []).size).toBe(0);
});

it('retries a table hold only with a local cutting instruction and an exact list match', () => {
  const list = readPieceList([rows]);
  const src = { file: '0', page: 1, op: 1, sub: 0 };
  const label = { id: 1, text: { ...item('A - Front', 1, 10), src } };
  const box = { minX: 0, maxX: 20, minY: 0, maxY: 100 };
  const cut = { ...item('Cut 2 mirrored', 2, 5), src };
  const recover = (texts: (typeof cut)[], reason = 'table') =>
    listedSheetLabels(list, [label], [{ seed: label, box, reason }], texts);
  expect(recover([cut])).toEqual(new Set([1]));
  expect(recover([{ ...cut, rotationDeg: 0.1 }])).toEqual(new Set([1]));
  expect(recover([{ ...cut, rotationDeg: 90 }]).size).toBe(0);
  expect(recover([]).size).toBe(0);
  expect(recover([{ ...cut, src: { ...src, page: 2 } }]).size).toBe(0);
  expect(recover([{ ...cut, anchor: { x: 21, y: 5 } }]).size).toBe(0);
  expect(recover([cut, cut]).size).toBe(0);
  expect(recover([cut], 'legend').size).toBe(0);
  expect(recover([cut], 'tile-frame').size).toBe(0);
});
