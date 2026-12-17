import { describe, expect, it } from 'vitest';

import { slotBefore } from './board-drag';

describe('slotBefore', () => {
  const rows = [
    { id: 1, top: 100, height: 100 },
    { id: 2, top: 210, height: 300 },
  ];

  it('takes the slot above the first card whose middle is below the pointer', () => {
    expect(slotBefore(rows, 90)).toBe(1);
    expect(slotBefore(rows, 149)).toBe(1);
    expect(slotBefore(rows, 151)).toBe(2);
    expect(slotBefore(rows, 359)).toBe(2);
  });

  it('falls to the end of the column below the last middle and in an empty column', () => {
    expect(slotBefore(rows, 361)).toBeNull();
    expect(slotBefore([], 100)).toBeNull();
  });
});
