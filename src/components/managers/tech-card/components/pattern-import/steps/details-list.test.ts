// Details B (2): the list of pieces — what a row reads, where a question goes, the header count.
import { describe, expect, it } from 'vitest';

import type { PieceSpec } from 'lib/pattern-import/types';
import { countWords, listRows, readLine } from './details-list';

const spec = (over: Partial<PieceSpec>) =>
  ({
    piecesPerGarment: 2,
    unfoldedFold: false,
    fabrics: ['fabric'],
    sizes: [{ notches: [1, 2, 3] }, { notches: [1, 2, 3, 4] }],
    ...over,
  }) as unknown as PieceSpec;

describe('a row reads what the program read, in one line', () => {
  it('count, fabrics, grain and the most notches of a size', () => {
    expect(readLine(spec({}), true)).toBe('cut 2 · fabric · grain ✓ · 4 notches');
  });
  it('on fold, no grain, no notches', () => {
    expect(
      readLine(spec({ piecesPerGarment: 1, unfoldedFold: true, fabrics: [], sizes: [] }), false),
    ).toBe('cut 1 on fold');
  });
  it('a piece not built yet says so', () => {
    expect(readLine(undefined, false)).toBe('not built yet');
  });
});

describe('questions go to their piece, in queue order; the file-wide ones on top', () => {
  it('rows keep the order of the pieces', () => {
    const { file, rows } = listRows(
      [
        { seed: 1, title: 'A', read: '' },
        { seed: 2, title: 'B', read: '' },
      ],
      [
        { key: 'outline', seed: null, label: 'outline?' },
        { key: 'q2b', seed: 2, label: 'fold?' },
        { key: 'q1', seed: 1, label: 'name?' },
        { key: 'q2a', seed: 2, label: 'grade?' },
      ],
      [{ key: 'grain:1', kind: 'grain', seed: 1, words: 'grain ✓' }],
      new Set([2]),
    );
    expect(file.map((q) => q.key)).toEqual(['outline']);
    expect(rows.map((r) => [r.seed, r.asks.map((q) => q.key), r.reads.length, r.answered])).toEqual(
      [
        [1, ['q1'], 1, false],
        [2, ['q2b', 'q2a'], 0, true],
      ],
    );
  });
});

describe('the header count', () => {
  it('questions and pieces, or nothing left', () => {
    expect(countWords(3, 14)).toBe('3 questions · 14 pieces');
    expect(countWords(0, 1)).toBe('nothing left · 1 piece');
  });
});
