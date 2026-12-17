import { describe, expect, it } from 'vitest';
import type { LibraryFolder, LibraryRef } from '../api/types';
import { buildTree, flattenTree } from '../hooks/useLibraryFolders';
import { canDropOn } from './drag';
import {
  LIBRARY_TREE_OPEN_KEY,
  currentFolderAncestors,
  folderTreeTarget,
  readOpenFolderIds,
  reconcileOpenFolderIds,
  type FolderTreeStorage,
  writeOpenFolderIds,
} from './folder-tree';

function memoryStorage(): FolderTreeStorage & { value: (key: string) => string | null } {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    value: (key) => values.get(key) ?? null,
  };
}

const folder = (id: number, parentId: number, name: string): LibraryFolder => ({
  id,
  parentId,
  name,
  createdAt: undefined,
  itemCount: 0,
  childCount: 0,
  color: '',
  topicIds: [],
  matches: false,
  systemRole: '',
  techCardId: 0,
  accessLevel: undefined,
});

describe('folder tree open state', () => {
  it('persists one sorted id set and prunes folders that vanished', () => {
    const storage = memoryStorage();
    writeOpenFolderIds(new Set([9, 2, 0]), storage);
    expect(storage.value(LIBRARY_TREE_OPEN_KEY)).toBe('[0,2,9]');

    const restored = readOpenFolderIds(storage);
    expect(restored).toEqual(new Set([0, 2, 9]));
    const pruned = reconcileOpenFolderIds(restored ?? new Set(), new Set([0, 2, 3]), new Set());
    writeOpenFolderIds(pruned, storage);

    expect(readOpenFolderIds(storage)).toEqual(new Set([0, 2]));
  });

  it('opens the root and every ancestor of the current folder', () => {
    const tree = buildTree([
      folder(1, 0, 'tech cards'),
      folder(2, 1, 'coats'),
      folder(3, 2, 'winter'),
      folder(4, 3, 'sample'),
    ]);
    const byId = new Map(flattenTree(tree).map((node) => [node.id, node]));

    expect(currentFolderAncestors(byId, 4)).toEqual(new Set([0, 1, 2, 3]));
    expect(currentFolderAncestors(byId, 'unfiled')).toEqual(new Set([0]));
    expect(currentFolderAncestors(byId, 'all')).toEqual(new Set());
  });
});

describe('folder tree drop targets', () => {
  const parent: Record<number, number> = { 1: 0, 2: 1, 3: 2 };
  const parentOf = (id: number) => parent[id];
  const ref = { source: 'file', id: 8 } as LibraryRef;

  it('uses the crumb rule for folders, library, and unfiled', () => {
    expect(folderTreeTarget(3)).toBe(3);
    expect(folderTreeTarget('all')).toBe(0);
    expect(folderTreeTarget('unfiled')).toBe(0);
    expect(canDropOn({ refs: [], folderIds: [1] }, folderTreeTarget(3), parentOf)).toBe(false);
    expect(canDropOn({ refs: [ref], folderIds: [] }, folderTreeTarget(2), parentOf)).toBe(true);
    expect(canDropOn({ refs: [], folderIds: [3] }, folderTreeTarget('unfiled'), parentOf)).toBe(
      true,
    );
  });
});
