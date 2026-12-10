// b9, 6 Dec (answer 2): the place window has one «the cut is right — keep it». On the pieces step
// it writes the size's `accept-outline` (what «Accept current outline» wrote before it was
// removed); on Check it only marks the spot kept and writes no edit.
import { describe, expect, it } from 'vitest';

import type { PieceCandidate, PieceEdit, PtMm } from 'lib/pattern-import/types';
import { acceptOutlineEdit } from 'lib/pattern-import/pieces/accept-outline';
import { keepSpot } from './check-board';
import { keepOnPieces } from './pieces-left';

const square = (s: number): PtMm[] => [
  { x: 0, y: 0 },
  { x: s, y: 0 },
  { x: s, y: s },
  { x: 0, y: s },
];

function heldSize(seed: number, rank: number): PieceCandidate {
  const points = square(100);
  return {
    seed,
    rank,
    outer: [],
    walls: [],
    inside: [],
    textsInside: [],
    outcome: 'leak',
    areaMm2: 0,
    cornerBase: {
      points,
      guard: { status: 'held', issues: [{ kind: 'corner_miss', at: points[0] }] },
    },
  } as unknown as PieceCandidate;
}

describe('keep it on the pieces step', () => {
  it('writes the size’s accept-outline — the same edit «Accept current outline» wrote', () => {
    const c = heldSize(1, 4);
    const other: PieceEdit = { kind: 'absent-size', seed: 2, rank: 4 } as PieceEdit;
    const edits = keepOnPieces([other], c);
    expect(edits).toEqual([other, acceptOutlineEdit(c, undefined)]);
    expect(edits?.[1]).toMatchObject({ kind: 'accept-outline', seed: 1, rank: 4 });
  });

  it('replaces an earlier acceptance of the same size, keeps the others', () => {
    const c = heldSize(1, 4);
    const earlier = { ...acceptOutlineEdit(c, undefined)!, key: 'old' } as PieceEdit;
    const elsewhere = acceptOutlineEdit(heldSize(3, 4), undefined)!;
    const edits = keepOnPieces([earlier, elsewhere], c)!;
    expect(edits).toHaveLength(2);
    expect(edits[0]).toBe(elsewhere);
    expect(edits[1]).toEqual(acceptOutlineEdit(c, undefined));
  });

  it('writes nothing when nothing closed is there to accept', () => {
    const c = { ...heldSize(1, 4), cornerBase: undefined } as PieceCandidate;
    expect(keepOnPieces([], c)).toBeNull();
  });
});

describe('keep it on Check', () => {
  it('returns to a previously opened but unanswered spot', () => {
    const state = new Map<string, 'kept' | 'mended' | 'opened'>([['b', 'opened']]);
    expect(keepSpot(state, ['a', 'b', 'c'], 'a', 0)).toBe('b');
    expect([...state]).toEqual([
      ['b', 'opened'],
      ['a', 'kept'],
    ]);
    // keepSpot takes no edits and returns none: the outline stays as written
    expect(keepSpot.length).toBe(4);
  });

  it('wraps to an earlier unanswered place and skips kept and mended places', () => {
    const state = new Map<string, 'kept' | 'mended' | 'opened'>([
      ['a', 'mended'],
      ['b', 'opened'],
      ['c', 'kept'],
    ]);
    expect(keepSpot(state, ['a', 'b', 'c', 'd'], 'd', 3)).toBe('b');
    expect(keepSpot(state, ['a', 'b', 'c', 'd'], 'b', 1)).toBeNull();
  });

  it('returns null after the last spot', () => {
    const state = new Map<string, 'kept' | 'mended' | 'opened'>();
    expect(keepSpot(state, ['a'], 'a', 0)).toBeNull();
    expect(state.get('a')).toBe('kept');
  });
});
