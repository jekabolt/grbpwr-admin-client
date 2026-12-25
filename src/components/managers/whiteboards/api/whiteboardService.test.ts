import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BoardObject } from '../model/objects';
import { whiteboardService as boards } from './whiteboardService';

let stored: string | null;
beforeEach(() => {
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
