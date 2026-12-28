import { describe, expect, it } from 'vitest';
import type { BoardObject } from '../model/objects';
import {
  fitSticky,
  minimumStickyWidth,
  resizeStickySide,
  stickyRatio,
  withFontSize,
} from './text-fit';

const note: BoardObject = {
  kind: 'sticky',
  id: 'note',
  x: 25,
  y: 12,
  width: 240,
  height: 240,
  text: '',
  author: 'author',
  color: 'Blue',
  shape: 'Rectangle',
  locked: false,
};

describe('sticky paper formats', () => {
  it.each([true, false])('snaps without moving the opposite edge (west=%s)', (west) => {
    const sign = west ? -1 : 1;
    expect(resizeStickySide(note, west, sign * 59)).toBe(note);
    const wide = resizeStickySide(note, west, sign * 5000);
    expect(wide).toMatchObject({ width: 360, height: 240, x: west ? -95 : 25, y: 12 });
    expect(resizeStickySide(wide, west, -sign * 61)).toEqual(note);
    expect(resizeStickySide(note, west, -sign * 5000)).toBe(note);
  });

  it('restores a wide note after saving, reloading and clearing overflow text', () => {
    const saved = { ...note, width: 360, height: 720, stickyGrowth: { base: 240, height: 720 } };
    expect(stickyRatio(saved)).toBe(1.5);
    expect(fitSticky(JSON.parse(JSON.stringify(saved)))).toEqual({ ...note, width: 360 });
    expect(stickyRatio({ ...saved, height: 600 })).toBe(1);
  });

  it('keeps the short side at the same minimum for both formats', () => {
    for (const paper of [note, resizeStickySide(note, false, 120)]) {
      const width = minimumStickyWidth(paper);
      const scaled = withFontSize({ ...paper, width }, 3.2, stickyRatio(paper));
      expect(scaled.height).toBe(48);
      expect(stickyRatio(scaled)).toBe(stickyRatio(paper));
    }
  });

  it('normalizes a legacy free-form sticky on resize and leaves shapes alone', () => {
    expect(resizeStickySide({ ...note, height: 395 }, false, 10)).toEqual(note);
    const shape = { ...note, kind: 'shape' as const, height: 395 };
    expect(fitSticky(shape)).toBe(shape);
  });
});
