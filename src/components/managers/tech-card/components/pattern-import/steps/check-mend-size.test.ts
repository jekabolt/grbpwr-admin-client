// 6f, 8 Dec (Leah): «no — mend it on pieces» on size 6-8 opened size 2 — a block written once for
// two sizes names them both, the manifest lists each, the lookup missed and pieces fell back to
// its default size. The pair is its first size.
import { describe, expect, it } from 'vitest';
import { rankOfSize } from './check-board';

const sizes = [
  { token: '00', rank: 0 },
  { token: '0', rank: 1 },
  { token: '2', rank: 2 },
  { token: '6', rank: 4 },
  { token: '8', rank: 5 },
];

describe('the size a check row sends to pieces', () => {
  it('an exact token', () => expect(rankOfSize(sizes, '8')).toBe(5));
  it('a pair is its first size', () => expect(rankOfSize(sizes, '6-8')).toBe(4));
  it('unknown stays unknown', () => expect(rankOfSize(sizes, 'XL')).toBeUndefined());
});
