// b9, 7 Dec: the Meaning step's marks question. «Yes, cut them» is keyed by the marks, not by the
// outline: an outline edit that leaves the marks as they were keeps the answer. The box takes the
// chains wholly inside it, and the count shown is of those chains only.
import { describe, expect, it } from 'vitest';

import type { PieceFamily, PieceSpec } from 'lib/pattern-import/types';
import { liveAnswers, type AnswerCtx, type Answers } from '../answers';
import { chainsInBox, markCount, marksKey, marksOfChains, openMarks } from './details-marks';

const pt = (x: number, y: number) => ({ x, y });
const drill = (x: number, y: number, chain?: number) => ({
  kind: 'drill',
  at: pt(x, y),
  ranges: [],
  chain,
});
const line = (pts: { x: number; y: number }[], chain?: number) => ({
  kind: 'internal',
  pts,
  closed: false,
  chain,
});
const spec = (seed: number, drills: number, internal: number) =>
  ({
    seed,
    sizes: ['S', 'M'].map((sizeToken, rank) => ({
      rank,
      sizeToken,
      cut: [],
      // hole i is read from chain i, inner line i from chain 100 + i
      drills: Array.from({ length: drills }, (_, i) => drill(10 + i * 5, 10, i)),
      internal: Array.from({ length: internal }, (_, i) =>
        line([pt(10, 20 + i), pt(30, 20 + i)], 100 + i),
      ),
    })),
  }) as unknown as PieceSpec;

const ctx = (scope: string, revs: Record<number, string>): AnswerCtx => ({ scope, revs });
const answers = (was: AnswerCtx, confirmedMarks: Record<number, string>) =>
  ({
    answerCtx: was,
    fileAllowance: null,
    foldListChecked: [],
    confirmedNames: [],
    editedNames: [],
    confirmedQuantities: {},
    confirmedMarks,
    overrides: {},
    operatorGrain: {},
    operatorFold: {},
    assignment: null,
  }) as unknown as Answers;

describe('«Yes, cut them» lives with the marks, not with the outline', () => {
  const bp = spec(0, 12, 11);
  const was = ctx('s', { 0: 's#0@a', 1: 's#1@b' });
  const given = answers(was, { 0: marksKey(bp) });
  it('an outline edit (every revision moves), the same marks: the answer stays', () => {
    const live = liveAnswers(given, ctx('s', { 0: 's#0@a2', 1: 's#1@b2' }));
    expect(openMarks([bp], live.confirmedMarks)).toEqual([]);
  });
  it('the marks changed: asked again', () => {
    const live = liveAnswers(given, ctx('s', { 0: 's#0@a2', 1: 's#1@b2' }));
    expect(openMarks([spec(0, 12, 10)], live.confirmedMarks).map((p) => p.seed)).toEqual([0]);
  });
  it('another scope (another legend, sheet, model): dropped', () => {
    const live = liveAnswers(given, ctx('t', { 0: 's#0@a', 1: 's#1@b' }));
    expect(openMarks([bp], live.confirmedMarks).map((p) => p.seed)).toEqual([0]);
  });
  it('a piece without marks is never asked', () => {
    expect(openMarks([spec(1, 0, 0)], {})).toEqual([]);
    expect(markCount(bp)).toEqual({ holes: 12, lines: 11 });
  });
});

describe('the box: the chains wholly inside it, and only their marks are counted', () => {
  // chain 0: the letter the hole was read from; 100: the inner line; 2: a line crossing the box
  const lines: { x: number; y: number }[][] = [];
  lines[0] = [pt(9, 9), pt(11, 11)];
  lines[2] = [pt(0, 15), pt(100, 15)];
  lines[100] = [pt(10, 20), pt(30, 20)];
  const fam = { seed: 0, candidates: [{ rank: 0, inside: [0, 100, 2] }] } as unknown as PieceFamily;
  const box = { minX: 0, minY: 0, maxX: 40, maxY: 25 };
  const bp = spec(0, 1, 1);
  it('a chain the box crosses is neither taken nor counted', () => {
    const ids = chainsInBox(bp, fam, lines, new Set(), box);
    expect(ids).toEqual([0, 100]);
    expect(marksOfChains(bp, ids)).toEqual({ holes: 1, lines: 1 });
    expect(marksOfChains(bp, [2])).toEqual({ holes: 0, lines: 0 });
  });
  it('a chain inside the box with no mark of the piece (a letter) is not taken', () => {
    const letters = [...lines];
    letters[3] = [pt(20, 5), pt(22, 6)];
    const withLetter = {
      seed: 0,
      candidates: [{ rank: 0, inside: [0, 100, 2, 3] }],
    } as unknown as PieceFamily;
    expect(chainsInBox(bp, withLetter, letters, new Set(), box)).toEqual([0, 100]);
  });
  it('a chain already ignored is not taken again', () => {
    expect(chainsInBox(bp, fam, lines, new Set([100]), box)).toEqual([0]);
  });
  it('a mark with no chain of its own is never counted', () => {
    const graded = spec(0, 1, 0);
    delete (graded.sizes[0].drills[0] as { chain?: number }).chain;
    delete (graded.sizes[1].drills[0] as { chain?: number }).chain;
    expect(marksOfChains(graded, [0])).toEqual({ holes: 0, lines: 0 });
  });
});

describe('6f, 8 Dec: the piece row says what goes in as marking', () => {
  it('inner lines first, holes after; nothing when the piece has none', async () => {
    const { marksLine } = await import('./details-marks');
    expect(marksLine({ holes: 0, lines: 3 })).toBe('3 inner lines');
    expect(marksLine({ holes: 1, lines: 1 })).toBe('1 inner line · 1 hole');
    expect(marksLine({ holes: 0, lines: 0 })).toBeNull();
  });
});
