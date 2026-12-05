import type { LibraryFolder, LibraryItem } from '../api/types';
import { buildTree, flattenTree } from '../hooks/useLibraryFolders';
import { libraryKindWord, relativeFolderPath } from './all-inside';
import { folderErrorWord, folderTriangle } from './folders';
import { toggleOpenFolder } from './list-view';
import { describe, expect, it } from 'vitest';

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
  systemRole: undefined,
  techCardId: undefined,
  accessLevel: undefined,
});

const folders = [folder(1, 0, 'pants'), folder(2, 1, 'fittings'), folder(3, 2, '2026-09-01')];

describe('folder path from tree', () => {
  const tree = buildTree(folders);
  const byId = new Map(flattenTree(tree).map((node) => [node.id, node]));

  it('is relative to the open folder and names direct rows here', () => {
    expect(relativeFolderPath(byId, 1, 3)).toBe('fittings / 2026-09-01');
    expect(relativeFolderPath(byId, 2, 2)).toBe('here');
    expect(relativeFolderPath(byId, 'all', 3)).toBe('pants / fittings / 2026-09-01');
    expect(relativeFolderPath(byId, 'all', 0)).toBe('here');
  });
});

describe('system folder fields', () => {
  it('keeps the role and tech card on the tree node', () => {
    const item = { ...folder(4, 0, 'workshop jacket'), systemRole: 'item', techCardId: 42 };
    expect(buildTree([item])[0]).toMatchObject({ systemRole: 'item', techCardId: 42 });
  });
});

const item = (name: string, contentType = '', type?: LibraryItem['type']): LibraryItem =>
  ({ name, contentType, type }) as LibraryItem;

describe('kind word', () => {
  it('uses the finder words and falls back to the extension', () => {
    expect(libraryKindWord(item('front.jpg'))).toBe('jpeg image');
    expect(libraryKindWord(item('back', 'image/png'))).toBe('png image');
    expect(libraryKindWord(item('pack.pdf'))).toBe('pdf document');
    expect(libraryKindWord(item('base.dxf'))).toBe('dxf pattern');
    expect(libraryKindWord(item('clip.mov', 'video/quicktime'))).toBe('video');
    expect(libraryKindWord(item('notes.txt', '', 'LIBRARY_FILE_TYPE_NOTE'))).toBe('note');
    expect(libraryKindWord(item('layout.psd'))).toBe('psd');
  });
});

describe('list open state', () => {
  it('opens several branches and closes only the chosen branch', () => {
    let open = toggleOpenFolder(new Set(), 2);
    open = toggleOpenFolder(open, 3);
    expect([...open]).toEqual([2, 3]);
    open = toggleOpenFolder(open, 2);
    expect([...open]).toEqual([3]);
  });
});

describe('folder disclosure', () => {
  it('points right while closed and down while open', () => {
    expect(folderTriangle(false)).toBe('▸');
    expect(folderTriangle(true)).toBe('▾');
  });
});

describe('system folder refusal', () => {
  it('uses the short app error word', () => {
    expect(folderErrorWord(new Error('FailedPrecondition: folder_system'))).toBe('system folder');
  });
});
