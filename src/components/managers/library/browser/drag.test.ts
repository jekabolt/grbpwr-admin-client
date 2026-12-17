import { describe, expect, it } from 'vitest';
import { type LibraryRef } from '../api/types';
import {
  EDGE_MAX_SPEED,
  EDGE_ZONE,
  canDropOn,
  dragPayload,
  dragRefs,
  edgeScrollStep,
  encodePayload,
  isSelfOrUnder,
  planDrop,
} from './drag';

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

// root ─ 1 ─ 2 ─ 3
//        └ 4
// root ─ 5
const PARENT: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 1, 5: 0 };
const parentOf = (id: number) => PARENT[id];

describe('isSelfOrUnder', () => {
  it('self', () => expect(isSelfOrUnder(1, 1, parentOf)).toBe(true));
  it('child and grandchild', () => {
    expect(isSelfOrUnder(2, 1, parentOf)).toBe(true);
    expect(isSelfOrUnder(3, 1, parentOf)).toBe(true);
  });
  it('parent is not under its child', () => expect(isSelfOrUnder(1, 2, parentOf)).toBe(false));
  it('sibling branch', () => expect(isSelfOrUnder(4, 2, parentOf)).toBe(false));
  it('root is under nothing', () => expect(isSelfOrUnder(0, 1, parentOf)).toBe(false));
  it('a parent loop ends', () => {
    const loop = (id: number) => ({ 7: 8, 8: 7 })[id];
    expect(isSelfOrUnder(7, 9, loop)).toBe(false);
  });
});

describe('canDropOn', () => {
  const p = (folderIds: number[], refs = [] as LibraryRef[]) => ({ refs, folderIds });
  it('folder onto itself: refused', () => expect(canDropOn(p([1]), 1, parentOf)).toBe(false));
  it('folder onto its descendant: refused', () => {
    expect(canDropOn(p([1]), 3, parentOf)).toBe(false);
  });
  it('folder onto a sibling or root: allowed', () => {
    expect(canDropOn(p([2]), 4, parentOf)).toBe(true);
    expect(canDropOn(p([3]), 0, parentOf)).toBe(true);
  });
  it('one bad folder refuses the whole drag', () => {
    expect(canDropOn(p([5, 1], [media(1)]), 2, parentOf)).toBe(false);
  });
  it('rows only: anywhere', () => expect(canDropOn(p([], [media(1)]), 3, parentOf)).toBe(true));
  it('empty: nowhere', () => expect(canDropOn(p([]), 3, parentOf)).toBe(false));
});

describe('dragPayload', () => {
  it('grabbed row in the selection: rows and folders together', () => {
    expect(dragPayload({ ref: media(1) }, [media(1), file(2)], [4])).toEqual({
      refs: [media(1), file(2)],
      folderIds: [4],
    });
  });
  it('grabbed folder in the selection: the whole selection', () => {
    expect(dragPayload({ folderId: 4 }, [media(1)], [4, 5])).toEqual({
      refs: [media(1)],
      folderIds: [4, 5],
    });
  });
  it('grabbed folder outside the selection: the folder alone', () => {
    expect(dragPayload({ folderId: 5 }, [media(1)], [4])).toEqual({ refs: [], folderIds: [5] });
  });
  it('grabbed row outside the selection: the row alone', () => {
    expect(dragPayload({ ref: file(9) }, [media(1)], [4])).toEqual({
      refs: [file(9)],
      folderIds: [],
    });
  });
  it('encodes rows and folders', () => {
    expect(encodePayload({ refs: [media(1)], folderIds: [4] })).toBe('m:1,folder:4');
  });
});

describe('planDrop', () => {
  it('rows to moveItems, folders to moveFolder', () => {
    expect(planDrop({ refs: [media(1)], folderIds: [4, 5] }, 2, parentOf)).toEqual({
      refs: [media(1)],
      folderIds: [4, 5],
    });
  });
  it('a folder already in the target needs no call', () => {
    expect(planDrop({ refs: [], folderIds: [2, 4] }, 1, parentOf).folderIds).toEqual([]);
    expect(planDrop({ refs: [], folderIds: [5, 4] }, 0, parentOf).folderIds).toEqual([4]);
  });
  it('a folder inside a dragged parent travels with it', () => {
    expect(planDrop({ refs: [], folderIds: [1, 3] }, 5, parentOf).folderIds).toEqual([1]);
  });
});
