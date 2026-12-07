import { describe, expect, it } from 'vitest';

import type { PieceFamily } from 'lib/pattern-import/types';

import { closedBySeed, joinsThatOpened } from './join-guard';

const fam = (seed: number, outcomes: string[]) =>
  ({
    seed,
    candidates: outcomes.map((outcome, rank) => ({ rank, outcome })),
  }) as unknown as PieceFamily;

describe('a join the program made is taken back when it opens closed sizes', () => {
  it('names the join that lost sizes, keeps the one that did not', () => {
    const before = closedBySeed([fam(1, ['closed', 'closed', 'leak']), fam(3, ['closed', 'leak'])]);
    const after = closedBySeed([fam(1, ['leak', 'leak', 'leak']), fam(3, ['closed', 'closed'])]);
    expect(
      joinsThatOpened(
        [
          { host: 1, part: 7 },
          { host: 3, part: 8 },
        ],
        before,
        after,
      ),
    ).toEqual([{ host: 1, part: 7, opened: 2 }]);
  });
});
