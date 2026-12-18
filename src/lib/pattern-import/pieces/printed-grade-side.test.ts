import type { PieceFamily, Sheet, ChainSet, SizeRun, PieceEdit } from '../types';
import { automaticDrafts } from './automatic-draft';

import { expect, it } from 'vitest';
import { printedSide } from './printed-grade-side';
const rect = (y: number) => [
  { x: 0, y },
  { x: 60, y },
  { x: 60, y: 50 },
  { x: 0, y: 50 },
];
const marks = (y: number) => Array.from({ length: 31 }, (_, i) => ({ x: i * 2, y }));
const arms = [0, 60].flatMap((x) => Array.from({ length: 9 }, (_, i) => ({ x, y: 2 * i })));
const ink = [...marks(0), ...arms];
const anchors = [rect(0), rect(6)];
it('moves only the predicted side to the shared print, including across vertex zero', () => {
  const original = rect(3);
  const ring = [...original.slice(1), original[0]];
  const next = printedSide(ring, ink, 4, anchors);
  expect(next?.points).toEqual([...rect(0).slice(1), rect(0)[0]]);
  expect(next?.points[1]).toBe(ring[1]);
  expect(next?.points[2]).toBe(ring[2]);
  expect(ring[0].y).toBe(3);
});
it('requires a single supported target and both turns', () => {
  for (const evidence of [
    ink.filter((p) => p.x < 25 || p.x > 35),
    [...ink, ...marks(3)],
    marks(0),
    ink.filter((p) => p.x !== 60 || p.y === 0),
    ink.filter((p) => p.x !== 60 || p.y !== 0),
  ]) {
    expect(printedSide(rect(3), evidence, 4, anchors)).toBeUndefined();
  }
});
it('declines a detached line, an unconfirmed size or a notch on the shared side', () => {
  expect(printedSide(rect(3), ink, 4, [rect(1), rect(6)])).toBeUndefined();
  expect(printedSide(rect(3), ink, 4, [rect(0)])).toBeUndefined();
  const notched = rect(0);
  notched.splice(1, 0, { x: 26, y: 0 }, { x: 30, y: 7 }, { x: 34, y: 0 });
  expect(printedSide(rect(3), ink, 4, [notched, rect(6)])).toBeUndefined();
});
it('keeps the result a draft and respects manual edits when grading a missing size', () => {
  const candidate = {
    seed: 1,
    rank: 1,
    outer: [],
    outcome: 'leak',
    gradeHint: { pred: rect(3), from: [0, 2] },
  };
  const ready = (rank: number, y: number) => ({
    seed: 1,
    rank,
    outcome: 'closed',
    outer: rect(y),
    guard: { status: 'ready', issues: [] },
  });
  const families = [
    { seed: 1, candidates: [ready(0, 0), candidate, ready(2, 6)] },
  ] as unknown as PieceFamily[];
  const sheet = {
    texts: [],
    poses: [{ widthMm: 200, heightMm: 200, toSheet: { a: 1, b: 0, c: 0, d: 1, e: -20, f: -20 } }],
  } as unknown as Sheet;
  const sizeInk = [
    ...ink,
    ...marks(50),
    ...[0, 60].flatMap((x) => Array.from({ length: 18 }, (_, i) => ({ x, y: 16 + 2 * i }))),
  ];
  const set = {
    chains: [],
    classes: [{ id: 1, role: 'size', evidence: [{ kind: 'recovered-motif', motif: [3, 4] }] }],
    printedInk: [{ classId: 1, lines: sizeInk.map((p) => [p]) }],
  } as unknown as ChainSet;
  const run = { sizes: [{ rank: 1, label: 'M', classId: 1 }] } as SizeRun;
  const apply = (edits: PieceEdit[]) =>
    automaticDrafts(families, sheet, set, edits, run)[0].candidates[1];
  const fixed = apply([]);
  expect(fixed.outer).toEqual(rect(0));
  expect(fixed.systemDraft).toMatchObject({
    method: 'prediction',
    from: [0, 2],
    guard: { status: 'ready' },
  });
  expect(fixed.operatorAccepted).toBeUndefined();
  expect(
    apply([
      {
        kind: 'shape-from',
        seed: 1,
        rank: 1,
        key: 'manual',
        from: [0, 2],
        noPrint: [],
        noPrintMm: 0,
      },
    ]),
  ).toBe(candidate);
});
