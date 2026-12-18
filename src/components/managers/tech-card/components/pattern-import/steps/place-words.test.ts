// b9, 7 Dec (A4, A5, A7): the words and groups the place window and the «left» list show.
import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceFamily } from 'lib/pattern-import/types';
import { oneLine, reachWords, refusalWords } from './corner-review';
import { leftGroups, type LeftItem } from './pieces-left';

describe('a refused preview (A4)', () => {
  it('splits the check sentence into the reason and what to do; points marked', () => {
    const r = refusalWords(
      'One side skips the repeated marks of this size. Choose points on the same printed row.',
      false,
    );
    expect(r).toEqual({
      reason: 'One side skips the repeated marks of this size',
      todo: 'Choose points on the same printed row.',
      at: 'points',
    });
  });
  it('a moved section that leaves the print: undo the drag or route; section marked', () => {
    const r = refusalWords('The moved section leaves the printed stroke of this size.', true);
    expect(r.reason).toBe('The moved section leaves the printed stroke of this size');
    expect(r.todo).toMatch(/Undo drag/);
    expect(r.at).toBe('section');
  });
  it('a refused route points back, not to the tool already on', () => {
    const r = refusalWords(
      'The whole outline still needs review: missed corner 0.30 mm.',
      false,
      true,
    );
    expect(r.todo).toContain('Back to suggested stroke');
    expect(r.todo).not.toContain('Route through points');
  });
});

describe('route through points: a mark in reach (A7)', () => {
  const at = { x: 0, y: 0 };
  it('null when a mark lies in the picture', () => {
    expect(reachWords([{ x: 5, y: 0 }], at, undefined, undefined)).toBeNull();
  });
  it('says which way the nearest mark past the place lies', () => {
    const w = reachWords(
      [
        { x: -5, y: 0 },
        { x: 30, y: 2 },
      ],
      at,
      { x: -5, y: 0 },
      undefined,
    );
    expect(w).toBe(
      'No printed mark of this size past the marked place in this picture: the nearest is 30 mm right — zoom out (mouse wheel) to reach it.',
    );
  });
  it('says the route cannot be drawn when no mark lies past the place', () => {
    expect(reachWords([{ x: -5, y: 0 }], at, { x: -5, y: 0 }, undefined)).toMatch(
      /cannot be drawn/,
    );
  });
});

describe('the «left» list: one row per piece (A5, A8)', () => {
  const item = (seed: number, rank: number): LeftItem => ({
    family: { seed } as PieceFamily,
    candidate: { seed, rank } as PieceCandidate,
    key: `${seed}/${rank}`,
  });
  it('groups the sizes of a piece in the order the list has them', () => {
    const g = leftGroups([item(2, 0), item(0, 0), item(2, 1), item(0, 3)]);
    expect(g.map((x) => x.map((i) => i.key))).toEqual([
      ['2/0', '2/1'],
      ['0/0', '0/3'],
    ]);
  });
});

describe('a refused save in the simplified window is one line (owner, 8 Dec)', () => {
  it('drops the sheet coordinates and «the marked one»', () => {
    expect(
      oneLine(
        'The whole outline still needs review: missed corner 0.84 mm at (26.1, 1171.6), the marked one',
      ),
    ).toBe('The whole outline still needs review: missed corner 0.84 mm');
  });
});
