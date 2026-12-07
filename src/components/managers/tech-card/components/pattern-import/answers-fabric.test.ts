// b9, 7 Dec (MDF110): «ignore this line» rewrote every ring's vertex list — the same rings, the
// same pieces — and the fabric answer was dropped with the revisions. The assignment names pieces
// by seed: it lives while the scope and the pieces are the same.
import { describe, expect, it } from 'vitest';

import { liveAnswers, type AnswerCtx, type Answers } from './answers';

const ctx = (scope: string, revs: Record<number, string>): AnswerCtx => ({ scope, revs });
const assignment = { byPurpose: { MAIN: [0, 1] }, proposals: [] };
const answers = (was: AnswerCtx) =>
  ({
    answerCtx: was,
    fileAllowance: null,
    foldListChecked: [],
    confirmedNames: [0],
    editedNames: [],
    confirmedQuantities: {},
    overrides: {},
    operatorGrain: {},
    operatorFold: {},
    assignment,
  }) as unknown as Answers;

describe('the fabric answer survives an outline edit that keeps the pieces', () => {
  const was = ctx('s', { 0: 's#0@a', 1: 's#1@b' });
  it('the outlines moved, the pieces are the same: kept', () => {
    const got = liveAnswers(answers(was), ctx('s', { 0: 's#0@a2', 1: 's#1@b2' }));
    expect(got.assignment).toBe(assignment);
    // a per-piece answer still follows its piece's revision
    expect(got.confirmedNames).toEqual([]);
  });
  it('a piece gone or added: dropped', () => {
    expect(liveAnswers(answers(was), ctx('s', { 0: 's#0@a' })).assignment).toBeNull();
    expect(
      liveAnswers(answers(was), ctx('s', { 0: 's#0@a', 1: 's#1@b', 2: 's#2@c' })).assignment,
    ).toBeNull();
  });
  it('another scope (sheet, grid, model, legend): dropped', () => {
    expect(liveAnswers(answers(was), ctx('t', { 0: 's#0@a', 1: 's#1@b' })).assignment).toBeNull();
  });
});
