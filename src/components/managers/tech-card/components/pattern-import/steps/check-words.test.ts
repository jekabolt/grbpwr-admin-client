// 6f, 8 Dec: Check and the header say a piece and its size, never a block name, a scope key or a
// check code.
import { describe, expect, it } from 'vitest';
import { GATE_STOP_WORDS } from '../ui-bits';
import { blocksInWords, noteInWords } from './check-words';

const word = (b: string) =>
  ({ 'SK_F_6-8': 'Skirt front size 6-8', SK_F_6: 'Skirt front size 6' })[b] ?? b;

describe('blocks and notes in words', () => {
  it('block names become the piece and its size, each once', () =>
    expect(blocksInWords(['SK_F_6-8', 'SK_F_6-8', 'SK_F_6'], word)).toBe(
      'Skirt front size 6-8, Skirt front size 6',
    ));
  it('a note keeps its words, the names said, longer first', () =>
    expect(noteInWords('SK_F_6-8: 4 mm off; SK_F_6: 2 mm off', ['SK_F_6', 'SK_F_6-8'], word)).toBe(
      'Skirt front size 6-8: 4 mm off; Skirt front size 6: 2 mm off',
    ));
  it('the scope key is dropped', () =>
    expect(noteInWords('main SK_F_6: off', ['SK_F_6'], word, 'main')).toBe(
      'Skirt front size 6: off',
    ));
  it('the header says a gate stop without codes', () => {
    expect(GATE_STOP_WORDS).not.toMatch(/G\d|main/);
  });
});
