import { describe, expect, it } from 'vitest';

import { cutlistActions, stopActions, type Stop } from './stop-actions';

const stops: Stop[] = [
  { kind: 'cutlist', pieces: [] },
  { kind: 'cutlist', pieces: [{ seed: 1, unfolded: false }] },
  {
    kind: 'cutlist',
    pieces: [
      { seed: 0, unfolded: false },
      { seed: 1, unfolded: true },
      { seed: 2, unfolded: false },
    ],
  },
];

describe('stop → actions', () => {
  it('every stop has an action', () => {
    for (const s of stops) expect(stopActions(s).length).toBeGreaterThan(0);
  });

  it('the cutting-list question offers the unfold tick of every piece on its own card', () => {
    const a = cutlistActions([
      { seed: 0, unfolded: false },
      { seed: 1, unfolded: true },
    ]);
    expect(a).toEqual([
      { kind: 'unfold', seed: 0, on: false },
      { kind: 'unfold', seed: 1, on: true },
      { kind: 'list-right' },
    ]);
  });
});
