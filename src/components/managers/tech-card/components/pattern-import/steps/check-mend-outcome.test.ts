import { describe, expect, it } from 'vitest';
import { mendOutcome } from './check-mend-outcome';

describe('what a mend on Check came to', () => {
  it('the place is gone, nothing else moved', () =>
    expect(mendOutcome('6-8', 0, ['10'], [])).toEqual(['size 6-8: the place is gone']));
  it('still there', () =>
    expect(mendOutcome('6-8', 2, [], ['6-8'])).toEqual(['size 6-8: still there — 2 places']));
  it('a confirmed neighbour taken back says so', () =>
    expect(mendOutcome('6-8', 0, ['10', '12'], ['12'])).toEqual([
      'size 6-8: the place is gone',
      'size 12 changed with this mend — asked again',
    ]));
});
