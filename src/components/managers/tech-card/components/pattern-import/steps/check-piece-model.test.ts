import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';

import { howClosed, howSentence, stretchesOf } from './check-piece-model';

const square: PtMm[] = [];
for (let x = 0; x < 100; x += 1) square.push({ x, y: 0 });
for (let y = 0; y < 100; y += 1) square.push({ x: 100, y });
for (let x = 100; x > 0; x -= 1) square.push({ x, y: 100 });
for (let y = 100; y > 0; y -= 1) square.push({ x: 0, y });
const base = { rank: 0, outcome: 'closed', outer: square } as unknown as PieceCandidate;
const label = (r: number) => String(10 + 2 * r);

describe('check: a size in stretches by where they came from', () => {
  it('read from the print: one black stretch round the whole cut', () => {
    const s = stretchesOf(base, label);
    expect(howClosed(base)).toBe('print');
    expect(s.map((x) => x.kind)).toEqual(['print']);
    expect(Math.round(s[0].mm)).toBe(400);
  });

  it('built from strokes: printed runs black, the gap the operator drew is his hand', () => {
    const c = {
      ...base,
      operatorCorner: square,
      operatorLine: { foundMm: 300, stretches: [{ source: 'hand', by: 'operator', mm: 100 }] },
      stretchLine: {
        strokes: [{ key: 'a', pts: square.slice(0, 301) }],
        joins: [],
        gaps: [{ closed: { source: 'hand', pts: [...square.slice(300), square[0]] } }],
      },
    } as unknown as PieceCandidate;
    const s = stretchesOf(c, label);
    expect(howClosed(c)).toBe('strokes');
    expect(s.map((x) => x.kind).sort()).toEqual(['hand', 'print']);
    expect(Math.round(s.find((x) => x.kind === 'hand')!.mm)).toBeGreaterThan(90);
  });

  it('cut as another size: one blue stretch, said as a copy', () => {
    const c = {
      ...base,
      operatorLine: { foundMm: 0, outlineOf: 2, stretches: [] },
    } as unknown as PieceCandidate;
    expect(howSentence(c, label)).toBe('Size 10 was cut exactly as size 14.');
    expect(stretchesOf(c, label)).toMatchObject([
      { kind: 'size', note: 'the outline of size 14, as it is' },
    ]);
  });

  it('as drawn: one red stretch', () => {
    const c = { ...base, operatorAsDrawn: true } as unknown as PieceCandidate;
    expect(stretchesOf(c, label).map((x) => x.kind)).toEqual(['drawn']);
  });
});
