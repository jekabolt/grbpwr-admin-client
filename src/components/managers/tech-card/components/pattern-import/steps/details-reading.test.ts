// Details B (6f, 8 Dec): Enter takes the program's reading — the `data-reading` answer — and
// nothing in a card without one.
import { describe, expect, it } from 'vitest';

import { READING, asPrinted, readingControl } from './details-read';

type El = { id: string; live: boolean; reading: boolean };
const root = (els: El[]) =>
  ({
    querySelectorAll: (sel: string) =>
      sel === '[data-reading]' ? els.filter((e) => e.reading) : [],
  }) as unknown as ParentNode;
const live = (e: HTMLElement) => (e as unknown as El).live;

describe('Enter takes the black answer', () => {
  it('the marker is the one attribute Enter looks for', () => {
    expect(READING).toEqual({ 'data-reading': '' });
  });
  it('the first live reading, not the first answer', () => {
    const r = root([
      { id: 'pick edge', live: true, reading: false },
      { id: 'solid edge', live: true, reading: true },
    ]);
    expect((readingControl(r, live) as unknown as El).id).toBe('solid edge');
  });
  it('a disabled reading is not taken', () => {
    expect(readingControl(root([{ id: 'x', live: false, reading: true }]), live)).toBeNull();
  });
  it('no reading on the card: Enter takes nothing', () => {
    expect(
      readingControl(root([{ id: 'cut on this line', live: true, reading: false }]), live),
    ).toBeNull();
    expect(readingControl(null, live)).toBeNull();
  });
});

describe('notches that differ by size: the reading is the export as printed', () => {
  it('a lone notch stays in its one size; counts stay as drawn', () => {
    expect(asPrinted('notch-lone')).toBe('only');
    expect(asPrinted('counts')).toBe('intended');
    expect(asPrinted('places')).toBe('intended');
  });
});
