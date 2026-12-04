import { describe, expect, it } from 'vitest';
import { type LibraryRef } from '../api/types';
import { EDGE_MAX_SPEED, EDGE_ZONE, dragRefs, edgeScrollStep } from './drag';

const media = (id: number) => ({ source: 'media', id }) as unknown as LibraryRef;
const file = (id: number) => ({ source: 'file', id }) as unknown as LibraryRef;

describe('dragRefs', () => {
  it('single tile, nothing selected: moves the tile', () => {
    expect(dragRefs(media(1), [])).toEqual([media(1)]);
  });
  it('tile in the selection: moves the whole selection', () => {
    const sel = [media(1), file(2), media(3)];
    expect(dragRefs(file(2), sel)).toBe(sel);
  });
  it('tile outside the selection: moves only the tile', () => {
    expect(dragRefs(media(9), [media(1), file(2)])).toEqual([media(9)]);
  });
  it('same id, other source is not the same tile', () => {
    expect(dragRefs(file(1), [media(1)])).toEqual([file(1)]);
  });
});

describe('edgeScrollStep', () => {
  const top = 0;
  const bottom = 1000;
  it('middle: no scroll', () => {
    expect(edgeScrollStep(500, top, bottom)).toBe(0);
  });
  it('top: scrolls up, faster at the edge', () => {
    const inner = edgeScrollStep(EDGE_ZONE - 10, top, bottom);
    const edge = edgeScrollStep(0, top, bottom);
    expect(inner).toBeLessThan(0);
    expect(edge).toBe(-EDGE_MAX_SPEED);
    expect(Math.abs(edge)).toBeGreaterThan(Math.abs(inner));
  });
  it('bottom: scrolls down, faster at the edge', () => {
    const inner = edgeScrollStep(bottom - EDGE_ZONE + 10, top, bottom);
    const edge = edgeScrollStep(bottom, top, bottom);
    expect(inner).toBeGreaterThan(0);
    expect(edge).toBe(EDGE_MAX_SPEED);
  });
  it('outside the viewport counts as the edge', () => {
    expect(edgeScrollStep(-50, top, bottom)).toBe(-EDGE_MAX_SPEED);
  });
});
