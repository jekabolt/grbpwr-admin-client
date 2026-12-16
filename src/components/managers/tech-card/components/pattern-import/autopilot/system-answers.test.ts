import { expect, it } from 'vitest';
import type { PieceFamily } from 'lib/pattern-import/types';
import { currentSystemAssumptions, mergeAssumptions, type Assumption } from './types';

it('retains the independent answers on a piece and drops only proof superseded by an undo', () => {
  const answer = (ref: string): Assumption => ({
    step: 'pieces',
    kind: 'system-stretch',
    seed: 2,
    ref,
    subject: 'Sleeve',
    answer: 'Join the printed ends',
    rule: 'Matched sides',
    evidence: [],
    strong: true,
    confidence: 1,
  });
  const first = answer('first'),
    second = answer('second');
  const manual = { ...first, kind: 'piece-edits' as const };
  const otherPiece = { ...second, seed: 3 };
  const wholeOutline = { ...second, kind: 'system-outline' as const };
  const list = mergeAssumptions([manual, first, otherPiece, wholeOutline], [second]);
  const families = [
    {
      seed: 2,
      candidates: [
        {
          stretchLine: {
            gaps: [
              { proof: { key: first.ref } },
              { proof: { key: second.ref }, closed: { by: 'system' } },
            ],
          },
        },
      ],
    },
  ] as unknown as PieceFamily[];
  expect(currentSystemAssumptions(list, families)).toEqual([manual, second]);
});
