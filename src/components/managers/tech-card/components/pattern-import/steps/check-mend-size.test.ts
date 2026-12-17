import { describe, expect, it } from 'vitest';
import { rankOfSize } from '../piece-focus';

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
