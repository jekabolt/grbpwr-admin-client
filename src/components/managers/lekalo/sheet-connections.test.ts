import { describe, expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import { sheetConnections, sheetPieceSteps } from './sheet-connections';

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
