import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';

import {
  howClosed,
  howSentence,
  noteOn,
  notCheckedNote,
  programMendRows,
  remarkLine,
  stretchesOf,
} from './check-piece-model';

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

describe('noteOn', () => {
  const all = ['BP_L_00-0', 'BP_R_00-0', 'BP_L_2-4'];
  it('keeps only the parts naming a block of this size', () => {
    const note =
      'BP_L 00-0: 23 of 26 carried; BP_R 00-0: 23 of 26 carried; BP_L 2-4: 23 of 27 carried';
    expect(noteOn(note, all, new Set(['BP_L_2-4']))).toBe('BP_L 2-4: 23 of 27 carried');
  });
  it('keeps a note that is not a list whole', () => {
    expect(noteOn('seam allowance missing', all, new Set(['BP_L_2-4']))).toBe(
      'seam allowance missing',
    );
  });
});

describe('remarkLine', () => {
  it('says G28 in the operator words, the worst side, no code', () => {
    expect(
      remarkLine(
        'G28-internals-carried',
        'BP_L 2-4: 23 of 27 internal lines carried; BP_R 2-4: 22 of 27 internal lines carried',
      ),
    ).toMatch(/^22 of 27 inner lines of this size are written to the file\./);
  });
  it('has no line when nothing of this size is named', () => {
    expect(remarkLine('G28-internals-carried', '')).toBeNull();
  });
  it('says any other remark in words, no code, no raw note', () => {
    const line = remarkLine('G5-features', 'P01_L: notches: 10 6, 12 6')!;
    expect(line).not.toMatch(/G5|P01|10 6/);
    expect(line).toMatch(/meaning/);
  });
  it('G22: the share on its own line, and what to do', () => {
    expect(
      remarkLine('G22-identity', 'P03_L 10: 0 % on its own line (motif 3.00/5.75), 0 % on another'),
    ).toBe(
      "None of this size's outline lies on its own printed line. Show the line of this size on pieces, or write it as drawn.",
    );
  });
});

describe('6f, 7 Dec: as drawn after the operator closed the size another way', () => {
  const shape = { operatorShape: { from: [0, 2], key: 'k', noPrintMm: 3 } };
  it('keeps the origin, says «not checked» as a remark', () => {
    const c = { rank: 1, operatorAsDrawn: true, ...shape } as unknown as PieceCandidate;
    expect(howClosed(c)).toBe('neighbour');
    expect(notCheckedNote(c)).toMatch(/as drawn/);
  });
  it('as drawn alone stays «drawn», no second label', () => {
    const c = { rank: 1, operatorAsDrawn: true } as unknown as PieceCandidate;
    expect(howClosed(c)).toBe('drawn');
    expect(notCheckedNote(c)).toBeNull();
  });
});

describe('6f, 8 Dec: the program’s own mends are rows Check can show and undo', () => {
  it('one row per mend, with the edit that takes it back', () => {
    const at = { x: 5, y: 6 };
    const patch = [at, { x: 7, y: 6 }];
    const c = {
      seed: 2,
      rank: 4,
      programMends: [{ kind: 'spur', at, shiftMm: 0.8, lenMm: 31, witness: 'shape', patch }],
    } as unknown as PieceCandidate;
    expect(programMendRows(c)).toEqual([
      {
        word: 'sharp turns',
        witness: 'shape',
        at,
        patch,
        shiftMm: 0.8,
        lenMm: 31,
        undo: { kind: 'mend-undo', seed: 2, rank: 4, fault: 'spur', at },
      },
    ]);
    expect(programMendRows({ seed: 2, rank: 4 } as PieceCandidate)).toEqual([]);
  });
});
