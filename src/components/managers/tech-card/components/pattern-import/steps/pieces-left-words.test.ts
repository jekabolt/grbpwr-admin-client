// 6f for the owner, 8 Dec: a held size is a remark to look at, not an open size.
import { describe, expect, it } from 'vitest';
import type { PieceCandidate } from 'lib/pattern-import/types';
import { sizesWord } from './pieces-left';

const held = { outcome: 'closed', guard: { status: 'held' } } as unknown as PieceCandidate;
const open = { outcome: 'open' } as unknown as PieceCandidate;

describe('the piece row counts open sizes and sizes to look at apart', () => {
  it('only open', () => expect(sizesWord([open, open], 18)).toBe('2 of 18 open'));
  it('only held', () => expect(sizesWord([held, held, held], 18)).toBe('3 of 18 to look at'));
  it('both', () =>
    expect(sizesWord([open, held, open, held, held], 18)).toBe('2 open · 3 to look at'));
  it('none', () => expect(sizesWord([], 18)).toBe('all 18 closed'));
});
