import { expect, it, vi } from 'vitest';
import {
  createObject,
  duplicateItems,
  resolveConnections,
  sectionLock,
  withChildren,
} from './objects';

it('creates and duplicates grouped stickies on an iPad LAN origin without crypto.randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const notes = [0, 240].map((x) => ({
      ...createObject('sticky', { x, y: 0 }, 'author'),
      groupId: 'original',
    }));
    const copies = duplicateItems(notes, new Set(notes.map((n) => n.id)), 'author', 20);
    expect(copies).toHaveLength(2);
    expect(new Set([...notes, ...copies].map((n) => n.id)).size).toBe(4);
    expect(copies[0].groupId).toBeTruthy();
    expect(copies[0].groupId).not.toBe('original');
    expect(copies[1].groupId).toBe(copies[0].groupId);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores independent child locks when switching a nested section to background only', () => {
  const make = (kind: 'section' | 'sticky') => createObject(kind, { x: 0, y: 0 }, 'author');
  const parent = make('section');
  const inner = { ...make('section'), sectionId: parent.id };
  const note = { ...make('sticky'), sectionId: inner.id };
  const manual = { ...make('sticky'), sectionId: parent.id, locked: true };
  const items = [parent, inner, note, manual];
  const ids = withChildren(items, new Set([parent.id]));
  const locked = sectionLock(items, parent, ids, 'all');
  expect(locked.every((o) => o.locked)).toBe(true);
  const bg = sectionLock(locked, locked[0], ids, 'background');
  expect(bg.map((o) => o.locked)).toEqual([true, false, false, true]);
  const copy = duplicateItems(locked, new Set([parent.id]), 'author', 20);
  expect(copy[0].priorLocks).toEqual([copy[3].id]);
});

it('detaches orphans without breaking surviving mind map edges or mutating undo snapshots', () => {
  const node = () => createObject('mindmap', { x: 0, y: 0 }, 'author');
  const parent = node();
  const child = { ...node(), parentNode: parent.id };
  const leaf = { ...node(), parentNode: child.id };
  const result = resolveConnections([child, leaf]);
  expect(result[0].parentNode).toBeUndefined();
  expect(result[1]).toBe(leaf);
  expect(child.parentNode).toBe(parent.id);
});
