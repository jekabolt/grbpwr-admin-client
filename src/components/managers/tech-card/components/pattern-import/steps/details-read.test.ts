// Details B (1): the four kinds the program answers itself, and the cases that stay questions.
import { describe, expect, it } from 'vitest';

import type { FoldAsk, SemanticsOutput } from 'lib/pattern-import/types';
import { drawnGrain, programAnswers, programReads, twoEvidenceFold } from './details-read';

const p = (x: number, y: number) => ({ x, y });
const fold = (over: Partial<FoldAsk>): FoldAsk =>
  ({
    seed: 5,
    evidence: [],
    edges: [{ a: p(0, 0), b: p(0, 100), lenMm: 100 }],
    suggested: 0,
    ...over,
  }) as FoldAsk;
type Sem = Pick<SemanticsOutput, 'blocked' | 'grainProposals' | 'folds' | 'foldList'>;
const sem = (over: Partial<Sem>): Sem => ({ blocked: [], ...over }) as Sem;
const none = new Set<string>();

describe('grain: read only from a line drawn on the sheet', () => {
  it('a drawn line is read, geometry alone is asked', () => {
    expect(drawnGrain({ evidence: ['drawn'] as never })).toBe(true);
    expect(drawnGrain({ evidence: ['geometry'] as never })).toBe(false);
    expect(drawnGrain({ evidence: [] })).toBe(false);
  });
  it('written for the blocked piece, marked as the program', () => {
    const s = sem({
      blocked: [{ seed: 3, reason: 'no-grain' }] as Sem['blocked'],
      grainProposals: [
        { seed: 3, a: p(0, 0), b: p(0, 1), evidence: ['drawn'] },
      ] as unknown as Sem['grainProposals'],
    });
    const out = programAnswers({ sem: s, hinted: new Set(), outlineCut: null, changed: none });
    expect(out.operatorGrain[3]).toMatchObject({ by: 'program', accepted: ['drawn'] });
    const off = programAnswers({
      sem: s,
      hinted: new Set(),
      outlineCut: null,
      changed: new Set(['grain:3']),
    });
    expect(off.operatorGrain[3]).toBeUndefined();
  });
});

describe('fold: two evidences unfold, one stays a question', () => {
  it('the suggested edge alone is one evidence', () => {
    expect(twoEvidenceFold(fold({}), false, false)).toBeNull();
  });
  it('a word, the cutting list or the AI is the second', () => {
    expect(twoEvidenceFold(fold({ evidence: ['FOLD'] }), false, false)).toEqual({
      a: p(0, 0),
      b: p(0, 100),
    });
    expect(twoEvidenceFold(fold({}), true, false)).not.toBeNull();
    expect(twoEvidenceFold(fold({}), false, true)).not.toBeNull();
  });
  it('no suggested edge, or a half offer, stays a question', () => {
    expect(twoEvidenceFold(fold({ suggested: null, evidence: ['FOLD'] }), true, true)).toBeNull();
    expect(
      twoEvidenceFold(fold({ half: {} as FoldAsk['half'], evidence: ['FOLD'] }), true, true),
    ).toBeNull();
  });
});

describe('outline: only with the layer word «cut»', () => {
  it('written as the cut line, unless changed', () => {
    const out = programAnswers({
      sem: sem({}),
      hinted: new Set(),
      outlineCut: { evidence: ['layer «Cut lines»'] },
      changed: none,
    });
    expect(out.fileAllowance).toMatchObject({ meaning: 'cut', origin: 'operator', by: 'program' });
    expect(
      programAnswers({
        sem: sem({}),
        hinted: new Set(),
        outlineCut: { evidence: [] },
        changed: new Set(['outline']),
      }).fileAllowance,
    ).toBeNull();
  });
});

describe('the reads shown: program answers and the unasked grade questions', () => {
  it('counts what the program gave, not what the operator gave', () => {
    const reads = programReads({
      operatorGrain: { 3: { by: 'program' }, 4: {} },
      operatorFold: { 5: { by: 'program' } },
      fileAllowance: { by: 'program' },
      gradeAsks: [
        { key: 'g1', seed: 6 },
        { key: 'g2', seed: 6, answer: 'all' },
        { key: 'g3', seed: 7 },
      ],
      changed: new Set(['grade:g3']),
    });
    expect(reads.map((r) => r.key)).toEqual([
      'outline',
      'grain:3',
      'fold:5',
      'grade:g1',
      'grade:g3',
    ]);
  });
});
