import { describe, expect, it } from 'vitest';

import type { GradeAsk } from 'lib/pattern-import/types';
import { answersOnPiece, earlierAnswer, earlierFirst } from './grade-reask';

describe('grade questions asked again after an outline change', () => {
  const answers = {
    'notch|3|18-20|e2|t0.41|gaaa': 'only',
    'counts|3|notches|18-20:2,22-24:1|gaaa': 'intended',
    'notch|4|18-20|e2|t0.41|gaaa': 'all',
  } as const;

  it('finds the earlier answer of the same kind, piece and size under the old outline', () => {
    expect(earlierAnswer(answers, 'notch|3|18-20|e1|t0.40|gbbb')).toBe('only');
    expect(earlierAnswer(answers, 'counts|3|notches|18-20:2,22-24:1|gbbb')).toBe('intended');
    expect(earlierAnswer(answers, 'notch|5|18-20|e2|t0.41|gbbb')).toBeNull();
    // the question answered under its own key is not «asked again»
    expect(earlierAnswer(answers, 'notch|3|18-20|e2|t0.41|gaaa')).toBeNull();
  });

  it('puts the earlier answer first and changes nothing else', () => {
    const list = [{ answer: 'none' }, { answer: 'all' }, { answer: 'only' }] as const;
    expect(earlierFirst(list, 'only').map((c) => c.answer)).toEqual(['only', 'none', 'all']);
    expect(earlierFirst(list, null).map((c) => c.answer)).toEqual(['none', 'all', 'only']);
  });

  it('counts the answers in force on one piece', () => {
    const asks = [
      { seed: 3, key: 'notch|3|18-20|e2|t0.41|gaaa' },
      { seed: 3, key: 'counts|3|notches|18-20:2,22-24:1|gaaa' },
      { seed: 3, key: 'counts|3|drills|18-20:1|gaaa' },
      { seed: 4, key: 'notch|4|18-20|e2|t0.41|gaaa' },
    ] as unknown as GradeAsk[];
    expect(answersOnPiece(asks, answers, 3)).toBe(2);
    expect(answersOnPiece(asks, answers, 4)).toBe(1);
    expect(answersOnPiece(undefined, answers, 3)).toBe(0);
  });
});
