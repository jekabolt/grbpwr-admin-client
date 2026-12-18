// owner, Leah 8 Dec: a place Check measured says where it is on the piece, not only its distance.
import { describe, expect, it } from 'vitest';
import { whereWords } from './place-view';

describe('where a measured place is', () => {
  it('a corner', () => expect(whereWords([0.1, 0.9])).toBe('top left'));
  it('an edge', () => expect(whereWords([0.5, 0.05])).toBe('bottom'));
  it('the middle', () => expect(whereWords([0.5, 0.5])).toBe('middle'));
  it('a side', () => expect(whereWords([0.95, 0.5])).toBe('right'));
});
