import { describe, expect, it } from 'vitest';
import type { Fault } from 'lib/pattern-import/pieces/guard/geometry';
import { outlineLocations, placeSentence, remarkLines, worstWords } from './outline-reasons';

// Oahu back 30-32 (6 Dec run): the size's own outline check, as the pieces step held it.
const back3032: Fault[] = [
  { kind: 'corner_miss', at: { x: 405, y: 1393 }, mm: 1.092 },
  { kind: 'corner_miss', at: { x: 224, y: 1603 }, mm: 0.94 },
  { kind: 'corner_miss', at: { x: 38, y: 824 }, mm: 0.855 },
  { kind: 'corner_miss', at: { x: 400, y: 1033 }, mm: 0.604 },
  { kind: 'jog', at: { x: 72, y: 1331 }, mm: 1.911 },
];

describe('5a (c): the remarks of one size in plain words', () => {
  it('says four corners missed and a step, worst kind first', () => {
    expect(remarkLines(back3032)).toEqual([
      'a sideways step of 1.9 mm',
      'four corners missed by 0.6–1.1 mm',
    ]);
  });
  it('names the worst remark on the queue row, not the corner base word', () => {
    expect(worstWords(back3032)).toBe('sideways step 1.9 mm · 5 remarks');
  });
  it('an unmeasured remark has no millimetres', () => {
    expect(remarkLines([{ kind: 'own', at: { x: 0, y: 0 } }])).toEqual([
      'one stretch whose line is not this size’s',
    ]);
  });
});

describe('the simplified place window says what is wrong in one sentence (owner, 8 Dec)', () => {
  it('a missed corner with its distance', () => {
    expect(placeSentence({ kind: 'corner_miss', mm: 0.62 })).toBe(
      'The cut misses the printed corner by 0.6 mm.',
    );
  });
  it('no place, no sentence', () => {
    expect(placeSentence(undefined)).toBeNull();
  });
});

it('groups two shoulders and the tip of a notch, keeping the remote corner separate', () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 3, y: 6 },
    { x: 6, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 50 },
    { x: 0, y: 50 },
  ];
  const faults: Fault[] = [
    { kind: 'corner_miss', at: ring[0] },
    { kind: 'corner_miss', at: ring[2] },
    { kind: 'corner_miss', at: ring[3] },
    { kind: 'spur', at: ring[1] },
  ];
  expect(outlineLocations(faults, ring).map((p) => p.indices)).toEqual([[0, 1, 3], [2]]);
  const moved = ring.map((p) => ({ x: 450 - p.y, y: 170 + p.x }));
  const reversed = [3, 2, 1, 0].map((i) => ({
    ...faults[i],
    at: moved[ring.indexOf(faults[i].at)],
  }));
  expect(outlineLocations(reversed, moved.slice().reverse()).map((g) => g.indices)).toEqual([
    [0, 2, 3],
    [1],
  ]);
});

it('keeps distinct nearby corners separate without a common spur, and groups repeated measurements across the ring seam', () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 7, y: 40 },
    { x: 0, y: 60 },
  ];
  const faults: Fault[] = [
    { kind: 'corner_miss', at: ring[1] },
    { kind: 'corner_over', at: { x: 0, y: 0.12 } },
    { kind: 'corner_miss', at: { x: 0.1, y: 0 } },
  ];
  expect(outlineLocations(faults, ring).map((g) => g.indices)).toEqual([[0], [1, 2]]);
});
