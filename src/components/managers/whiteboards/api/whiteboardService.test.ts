import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentHost } from 'lib/host';
import type { BoardObject } from '../model/objects';
import { whiteboardService as boards } from './whiteboardService';

vi.mock('lib/host', () => ({ currentHost: vi.fn() }));

let stored: string | null;
beforeEach(() => {
  vi.mocked(currentHost).mockReturnValue({ kind: 'legacy', slug: '', base: '' });
  stored = null;
  vi.stubGlobal('localStorage', {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('restores a board with its DXF reference and refuses a stale write from a second tab', async () => {
  const { uuid } = await boards.AddWhiteboard({ title: 'Test' });
  const obj = {
    kind: 'image',
    id: 'front',
    dxfSource: { id: 123, name: 'front.dxf' },
  } as BoardObject;
  await boards.SaveWhiteboardDocument(uuid, [obj], 0);
  await boards.ArchiveWhiteboard(uuid, true);
  expect(await boards.ListWhiteboards()).toEqual([]);
  expect(await boards.ListWhiteboards({ archived: true })).toMatchObject([
    { uuid, objectCount: 1 },
  ]);
  await boards.ArchiveWhiteboard(uuid, false);
  await expect(boards.SaveWhiteboardDocument(uuid, [], 0)).rejects.toThrow(/another tab/);
  expect(await boards.GetWhiteboardDocument(uuid)).toEqual({ objects: [obj], revision: 1 });
  expect(await boards.ListWhiteboards()).toMatchObject([{ uuid, objectCount: 1 }]);
});

it.each(['{', '{}', '[null]', ''])('preserves unreadable browser storage %j', async (value) => {
  stored = value;
  await expect(boards.AddWhiteboard({ title: 'Test' })).rejects.toThrow();
  expect(stored).toBe(value);
});

it('keeps the previous revision when browser storage is full and accepts a retry', async () => {
  const { uuid } = await boards.AddWhiteboard({ title: 'Test' });
  const obj = { kind: 'sticky', id: 's' } as BoardObject;
  const before = stored;
  const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  await expect(boards.SaveWhiteboardDocument(uuid, [obj], 0)).rejects.toThrow(/storage is full/i);
  expect(stored).toBe(before);
  await boards.SaveWhiteboardDocument(uuid, [obj], 0);
  expect(await boards.GetWhiteboardDocument(uuid)).toEqual({ objects: [obj], revision: 1 });
  write.mockRestore();
});

it('keeps the legacy board key and isolates the local list between workspaces', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  await boards.AddWhiteboard({ title: 'Legacy' });
  expect(values.has('whiteboards:v1')).toBe(true);
  const team = (slug: string) =>
    vi.mocked(currentHost).mockReturnValue({ kind: 'team', slug, base: 'example.net' });
  team('sample-one');
  expect(await boards.ListWhiteboards()).toEqual([]);
  const { uuid } = await boards.AddWhiteboard({ title: 'Ink' });
  team('sample-two');
  expect(await boards.ListWhiteboards()).toEqual([]);
  await boards.AddWhiteboard({ title: 'Sketch' });
  team('sample-one');
  expect(await boards.ListWhiteboards()).toMatchObject([{ uuid, title: 'Ink' }]);
});

it('recovers a stale draft as an independent copy without modifying either revision', async () => {
  const original = await boards.AddWhiteboard({ title: 'Original' });
  const item = { kind: 'text', id: 'note', text: 'Latest' } as BoardObject;
  await boards.SaveWhiteboardDocument(original.uuid, [item], 0);
  const draft = [{ ...item, text: 'My draft' }];
  const copy = await boards.AddWhiteboard({ title: 'Copy' }, draft);
  expect(copy.uuid).not.toBe(original.uuid);
  expect(copy.objectCount).toBe(1);
  expect(await boards.GetWhiteboardDocument(original.uuid)).toEqual({
    objects: [item],
    revision: 1,
  });
  expect(await boards.GetWhiteboardDocument(copy.uuid)).toEqual({ objects: draft, revision: 1 });
});
