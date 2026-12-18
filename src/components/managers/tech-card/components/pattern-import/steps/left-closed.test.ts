// The «left» card after a save (place-panel mockup, third column): how the size was closed, what
// comes next.
import { describe, expect, it } from 'vitest';

import type { PieceEdit, PieceFamily, PieceCandidate } from 'lib/pattern-import/types';
import { closedWords, nextAfter } from './left-closed';
import type { LeftItem } from './pieces-left';

const label = (r: number) => String(70 + 2 * r);

describe('how the size was closed', () => {
  const before: PieceEdit[] = [{ kind: 'not-a-piece', seed: 9 }];
  it('the outline of another size', () => {
    const after = [...before, { kind: 'outline-of', seed: 5, rank: 1, from: 3 } as PieceEdit];
    expect(closedWords({ before, after, seed: 5, rank: 1 }, label)).toBe(
      'takes the outline of size 76',
    );
  });
  it('no edit added: the pen, which writes no piece edit', () => {
    expect(closedWords({ before, after: before, seed: 5, rank: 1 }, label)).toBe(
      'follows the line you showed',
    );
  });
  it('an edit taken away: the join undone', () => {
    expect(closedWords({ before, after: [], seed: 5, rank: 1 }, label)).toBe(
      'closed again: the join is undone',
    );
  });
});

describe('what comes next', () => {
  const item = (seed: number, rank: number): LeftItem => ({
    family: { seed } as PieceFamily,
    candidate: { rank } as PieceCandidate,
    key: `${seed}/${rank}`,
  });
  it('the next size of the same piece first', () => {
    expect(nextAfter([item(2, 0), item(5, 3)], 5)?.key).toBe('5/3');
  });
  it('else the next row', () => {
    expect(nextAfter([item(2, 0)], 5)?.key).toBe('2/0');
  });
  it('nothing when no row is left', () => {
    expect(nextAfter([], 5)).toBeNull();
  });
});
