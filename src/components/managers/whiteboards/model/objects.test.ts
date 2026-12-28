import { expect, it, vi } from 'vitest';
import { createObject, duplicateItems } from './objects';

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
