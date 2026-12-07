import { describe, expect, it } from 'vitest';
import type { FoundLine, StretchGap } from 'lib/pattern-import/pieces/stretch';
import { acceptAllEdits, foreignWords, gapWhy, yourGaps } from './stretch-panel';

const p = (x: number, y: number) => ({ x, y });
const gap = (i: number, proposal?: StretchGap['proposal']) =>
  ({ i, from: p(0, 0), to: p(10, 0), mm: 10, printed: 0, bends: false, proposal }) as StretchGap;
const line = {
  seed: 4,
  rank: 1,
  key: 'k',
  accepted: false,
  gaps: [
    gap(0, { source: 'straight', pts: [p(0, 0), p(10, 0)] }),
    gap(1, {
      source: 'print',
      pts: [p(0, 0), p(0, 100), p(10, 0)],
      of: ['80', 'common'],
      foreign: ['80'],
    }),
    gap(2),
  ],
} as unknown as FoundLine;

describe("a proposal on another size's print (6f, 7 Dec: palto 5/76)", () => {
  it('is in no batch: «accept all» takes the line and the other proposals only', () => {
    const edits = acceptAllEdits(line);
    expect(edits.map((e) => e.kind)).toEqual(['found-line', 'stretch']);
    expect(edits[1]).toMatchObject({ from: p(0, 0), to: p(10, 0), source: 'straight' });
  });

  it('counts for the operator, with the size it runs on as the reason', () => {
    expect(yourGaps(line).map((g) => g.i)).toEqual([1, 2]);
    expect(gapWhy(line.gaps[1])).toBe('on the print of size 80');
  });

  it('carries one line: how long, whose print, when to accept', () => {
    expect(foreignWords([p(0, 0), p(0, 100), p(10, 0)], ['80', '88'])).toBe(
      '200 mm along the print of sizes 80, 88 — accept only if these sizes share this line here.',
    );
  });
});
