import { describe, expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import {
  reviewPieceNames,
  reviewStep,
  sheetConnections,
  sheetPieceSteps,
} from './sheet-connections';

function side(pieceId: string, lengthMm = 40) {
  const samples = [
    { x: 0, y: 0 },
    { x: lengthMm, y: 0 },
  ];
  return { pieceId, samples, fitSewingSamples: samples, lengthMm };
}
function project(tailLength: number, reverse = false) {
  const a = side('a'),
    b = side('b', tailLength),
    c = side('c'),
    d = side('d');
  return {
    pieces: ['a', 'b', 'c', 'd'].map((pieceId) => ({ pieceId, pieceLineKey: pieceId })),
    pieceFeatures: new Map(),
    seams: [
      {
        id: 'join',
        operationNumber: 1,
        proportional: true,
        direction: reverse ? 'reversed' : 'same',
        sideA: a,
        sideATail: [b],
        sideB: c,
        sideBTail: [d],
      },
    ],
  } as unknown as ShirtFixture;
}

describe('piece connections in the fitting assembly', () => {
  it('distinguishes same-name pieces only for review, also after a rename', () => {
    const source = (identity: string, sheet = 1) => ({
      slot: PURPOSE.lining,
      source: { identity, sheet },
    });
    const f = {
      sheetLayers: {
        originByPiece: new Map([
          ['a', source('one')],
          ['b', source('two')],
          ['c', source('one', 2)],
          ['d', source('four')],
        ]),
      },
    } as unknown as ShirtFixture;
    const names = new Map([
      ['a', 'label'],
      ['b', 'label'],
      ['c', 'other'],
      ['d', 'custom'],
    ]);
    expect([...reviewPieceNames(f, names).values()]).toEqual([
      'label (one)',
      'label (two)',
      'other',
      'custom',
    ]);
    expect(names.get('a')).toBe('label');
    names.set('b', 'manual');
    names.set('c', 'label');
    expect([...reviewPieceNames(f, names).values()]).toEqual([
      'label (sheet 1)',
      'manual',
      'label (sheet 2)',
      'custom',
    ]);
    expect(reviewPieceNames(project(40), names)).toBe(names);
  });

  it('distinguishes a card step from a table row and checks skipped composite tails', () => {
    const operations = [{ operationNumber: 70, seamKeys: ['join'] }];
    const f = {
      ...project(40),
      sheetLayers: { card: { operations } },
      patternSlots: new Map([['d', PURPOSE.interfacing]]),
    } as unknown as ShirtFixture;
    const row = f.seams[0]!;
    expect(reviewStep(f, row, false)).toBe('step 70 · interfacing');
    expect(reviewStep(f, row, true)).toBe('step 70');
    expect(reviewStep(f, { ...row, id: 'manual', sideBTail: [] }, false)).toBe('');
    operations.push({ operationNumber: 80, seamKeys: ['join'] });
    expect(reviewStep(f, row, true)).toBe('');
  });

  it('joins only actual partners in a two-sided chain, in either direction', () => {
    expect(sheetConnections(project(40)).closed).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ]);
    expect(sheetConnections(project(40, true)).closed).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ]);
    expect(sheetConnections(project(41)).closed).toHaveLength(1);
  });

  it('keeps an unreadable chain unverified', () => {
    expect(sheetConnections(project(0)).unchecked).toEqual([1]);
  });

  it('separates edge stitches, interior stitches and closed fasteners', () => {
    const f = project(40);
    const link = { a: side('a'), b: side('b') };
    const tacked = { ...f, layerGuides: [link] } as unknown as ShirtFixture;
    const buttoned = { ...f, authoredFasteners: [link] } as unknown as ShirtFixture;
    expect(sheetConnections(tacked).edges).toHaveLength(2);
    expect(sheetConnections(tacked).stitched).toHaveLength(1);
    expect(sheetConnections(buttoned).stitched).toHaveLength(2);
    expect(sheetConnections(buttoned).closed).toHaveLength(1);
    const open = {
      ...f,
      authoredFasteners: [{ ...link, initiallyOpen: true }],
    } as unknown as ShirtFixture;
    expect(sheetConnections(open).closed).toHaveLength(2);
  });

  it('traces an isolated panel to its own steps, ignoring excluded pieces and self seams', () => {
    const f = {
      pieces: [side('a'), side('b')],
      sheetLayers: {
        lineByPiece: new Map([['a', 'i']]),
        card: {
          operations: [
            { operationNumber: 3, inputKeys: ['i'] },
            { operationNumber: 2, inputKeys: ['unit'] },
            { operationNumber: 1, pieceLineKeys: ['i'], inputKeys: ['i'] },
          ],
        },
      },
      seams: [{ sideA: side('a'), sideB: side('a') }],
      layerGuides: [{ a: side('a'), b: side('omitted') }],
    } as unknown as ShirtFixture;
    expect(sheetConnections(f).closed).toEqual([['a'], ['b']]);
    expect(sheetPieceSteps(f, 'a')).toEqual([1, 3]);
    expect(sheetPieceSteps(f, 'b')).toEqual([]);
  });
});
