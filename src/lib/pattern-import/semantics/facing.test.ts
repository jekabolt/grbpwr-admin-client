import { expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, Sheet } from '../types';
import { facingFolds } from './facing';

const bbox = { minX: -100, minY: -10, maxX: 100, maxY: 10 };
const edge = (y: number) => Array.from({ length: 801 }, (_, i) => ({ x: i / 4 - 100, y }));
const candidate = {
  rank: 0,
  bbox,
  outer: [...edge(-10), ...edge(10).reverse()],
} as PieceCandidate;
const sheet = { texts: [{ text: 'Fold line', bbox, rotationDeg: 0 }] } as Pick<Sheet, 'texts'>;

function read(lines: [number, number][]) {
  const chains = lines.map(([y, inset]) => ({
    pts: [
      { x: -100 + inset, y },
      { x: 100 - inset, y },
    ],
    lengthMm: 200 - 2 * inset,
    closed: false,
  }));
  chains.push({
    pts: [
      { x: 100, y: 11 },
      { x: 110, y: 21 },
    ],
    lengthMm: Math.sqrt(200),
    closed: false,
  });
  const set = {
    chains,
    classes: [
      {
        role: 'size',
        chains: chains.map((_, i) => i),
        evidence: [{ kind: 'nesting-order', rank: 0 }],
      },
    ],
  } as unknown as ChainSet;
  return facingFolds(candidate, set, sheet, 1);
}

it('keeps the first interior fold and still checks later lines for a cut-off facing', () => {
  const result = read([
    [0, 0],
    [1, 1],
    [11, 0],
  ]);
  expect(result.interior.map((f) => f.chains)).toEqual([[0]]);
  expect(result.interior[0].pts).toHaveLength(401);
  expect(result.cutOff.map((f) => f.chains)).toEqual([[2]]);
});

it('includes the closing edge and keeps the along-edge distance limit inclusive', () => {
  expect(read([[11, 0]]).cutOff).toHaveLength(1);
  expect(read([[11.01, 0]]).cutOff).toHaveLength(0);
  expect(read([[0, 0]]).interior).toHaveLength(1);
});
