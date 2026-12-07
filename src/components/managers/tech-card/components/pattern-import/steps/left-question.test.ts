// b9, 7 Dec: the place window's «not offered» sentence and the «left» card's question, per kind.
import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily } from 'lib/pattern-import/types';
import { notOfferedWords } from './outline-reasons';
import { foundShare, leftQuestion, rowWords } from './pieces-left';
import { apartRows } from './sizes-apart';

describe('the blue line not offered (b9 а)', () => {
  it('one sentence with the distance, no check label, no «(new)»', () => {
    expect(notOfferedWords([{ kind: 'corner_miss', mm: 0.456 }])).toBe(
      'The blue line was not offered: it misses the corner by 0.46 mm.',
    );
  });
  it('two faults of one kind are said once per wording', () => {
    expect(
      notOfferedWords([
        { kind: 'jump', mm: undefined },
        { kind: 'jump', mm: undefined },
      ]),
    ).toBe("The blue line was not offered: it runs onto another size's line.");
  });
});

describe('the «left» card asks one question per kind of row', () => {
  const cand = (over: Partial<PieceCandidate>) => ({ areaMm2: 0, ...over }) as PieceCandidate;
  it('no closed outline', () => {
    expect(leftQuestion(cand({ outcome: 'leak' }), '72')).toEqual({
      what: 'Size 72 has no closed outline on this piece.',
      ask: 'How do you want to close it?',
    });
  });
  it('a join that opened the size says so before anything else', () => {
    const q = leftQuestion(
      cand({ outcome: 'leak', mergeOpen: { part: 1 } as PieceCandidate['mergeOpen'] }),
      '72',
    );
    expect(q.what).toMatch(/joined/);
    expect(q.ask).toMatch(/^Undo the join/);
  });
  it('a sliver names its area', () => {
    expect(leftQuestion(cand({ outcome: 'tiny', areaMm2: 420 }), 'M').what).toBe(
      'Size M closes only a sliver of 4 cm² here.',
    );
  });
  it('sizes not told apart ask which line is the size', () => {
    expect(leftQuestion(cand({ outcome: 'refused' }), 'S').ask).toBe('Which line is size S?');
  });
});

describe('a row of the list says what tells it apart (coordinator, 7 Dec)', () => {
  const cand = (over: Partial<PieceCandidate>) => ({ areaMm2: 0, ...over }) as PieceCandidate;
  it('the length found and its open gaps', () => {
    const gap = (closed: boolean) => ({ closed: closed ? {} : undefined });
    const line = {
      foundMm: 2380,
      gaps: [gap(false), gap(false), gap(true)],
    } as unknown as PieceCandidate['stretchLine'];
    expect(rowWords(cand({ outcome: 'leak', stretchLine: line }))).toBe(
      'no closed outline · 2.4 m of its line found, 2 gaps',
    );
  });
  it('under a metre in mm', () => {
    const line = { foundMm: 412.4, gaps: [] } as unknown as PieceCandidate['stretchLine'];
    expect(rowWords(cand({ outcome: 'leak', stretchLine: line }))).toBe(
      'no closed outline · 412 mm of its line found',
    );
  });
  it('out of the nearest closed size of the piece', () => {
    const line = { foundMm: 383, gaps: [{}, {}] } as unknown as PieceCandidate['stretchLine'];
    const square = (side: number) => [
      { x: 0, y: 0 },
      { x: side, y: 0 },
      { x: side, y: side },
      { x: 0, y: side },
    ];
    const family = {
      candidates: [
        cand({ rank: 4, outcome: 'closed', outer: square(100) }),
        cand({ rank: 2, outcome: 'closed', outer: square(625) }),
      ],
    } as unknown as PieceFamily;
    expect(rowWords(cand({ rank: 1, outcome: 'leak', stretchLine: line }), family)).toBe(
      'no closed outline · 383 mm of ~2.5 m found, 2 gaps',
    );
  });
  it('nothing found', () => {
    expect(rowWords(cand({ outcome: 'refused' }))).toBe('no closed outline · nothing found');
  });
});

describe('item 6: how much of its line a size found', () => {
  const cand = (over: Partial<PieceCandidate>) => ({ areaMm2: 0, ...over }) as PieceCandidate;
  const square = (side: number) => [
    { x: 0, y: 0 },
    { x: side, y: 0 },
    { x: side, y: side },
    { x: 0, y: side },
  ];
  it('found ink over the nearest closed perimeter', () => {
    const family = {
      candidates: [cand({ rank: 2, outcome: 'closed', outer: square(250) })],
    } as unknown as PieceFamily;
    const line = { foundMm: 250, gaps: [] } as unknown as PieceCandidate['stretchLine'];
    expect(foundShare(cand({ rank: 1, outcome: 'leak', stretchLine: line }), family)).toBe(0.25);
  });
  it('nothing closed to compare with', () => {
    expect(foundShare(cand({ rank: 1, outcome: 'leak' }))).toBeNull();
  });
});

describe('item 6: tell the sizes apart, a row per size', () => {
  it('waiting and written as drawn, smallest first, with what kept your outline', () => {
    const m = (e: [number, number[]][]) => new Map(e.map(([k, v]) => [k, new Set(v)]));
    expect(apartRows(m([[3, [1, 2]]]), m([[1, [1, 2, 3]]]), m([[1, [2]]]))).toEqual([
      { rank: 1, waiting: 0, drawn: 3, kept: 1 },
      { rank: 3, waiting: 2, drawn: 0, kept: 0 },
    ]);
  });
});
