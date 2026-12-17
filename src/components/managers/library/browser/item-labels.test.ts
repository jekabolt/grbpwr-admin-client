import { beforeEach, describe, expect, it, vi } from 'vitest';
import { labelLibraryItems } from '../api/library';
import {
  addTopicLabelDelta,
  colorLabelDelta,
  hasLabelTargets,
  itemColor,
  itemTopics,
  labelLibraryItemsRequest,
  newTopicLabelDelta,
  removeTopicLabelDelta,
  type LibraryItem,
  type LibraryRef,
} from '../api/types';
import { newFolderFirst } from './folders';

const labelItems = vi.hoisted(() => vi.fn(async () => ({ newTopicIds: [] })));

vi.mock('api/api', () => ({ adminService: { LabelLibraryItems: labelItems } }));

const file = (id: number): LibraryRef => ({ source: 'file', id });
const media = (id: number): LibraryRef => ({ source: 'media', id });

describe('library label deltas', () => {
  beforeEach(() => labelItems.mockClear());

  it('removes one assigned topic', () => {
    expect(labelLibraryItemsRequest([file(7)], [], removeTopicLabelDelta(4))).toMatchObject({
      fileIds: [7],
      removeTopicIds: [4],
      setColor: undefined,
    });
  });

  it('adds an existing topic', () => {
    expect(labelLibraryItemsRequest([], [3], addTopicLabelDelta(9))).toMatchObject({
      folderIds: [3],
      addTopicIds: [9],
    });
  });

  it('creates a typed topic', () => {
    expect(labelLibraryItemsRequest([file(7)], [], newTopicLabelDelta('  fabric  '))).toMatchObject(
      {
        fileIds: [7],
        newTopics: ['fabric'],
      },
    );
  });

  it('sets only the clicked colour', () => {
    expect(labelLibraryItemsRequest([], [3], colorLabelDelta('blue'))).toMatchObject({
      folderIds: [3],
      setColor: true,
      color: 'blue',
      addTopicIds: undefined,
      removeTopicIds: undefined,
    });
  });

  it('sends photos beside files and folders in a mixed bulk payload', () => {
    expect(
      labelLibraryItemsRequest(
        [file(7), media(7), file(8), file(7), media(7), media(2)],
        [3, 4, 3],
        addTopicLabelDelta(9),
      ),
    ).toMatchObject({ fileIds: [7, 8], mediaIds: [7, 2], folderIds: [3, 4], addTopicIds: [9] });
  });

  it('labels a photo alone', () => {
    const request = labelLibraryItemsRequest([media(5)], [], colorLabelDelta('red'));
    expect(request).toMatchObject({
      fileIds: undefined,
      mediaIds: [5],
      folderIds: undefined,
      setColor: true,
      color: 'red',
    });
    expect(hasLabelTargets(request)).toBe(true);
    expect(hasLabelTargets(labelLibraryItemsRequest([], [], colorLabelDelta('red')))).toBe(false);
  });

  it('reads a photo label from the item and a file label from its file', () => {
    const photo = { color: 'green', topics: [{ id: 4, name: 'look' }] } as LibraryItem;
    const doc = {
      file: { color: 'blue', topics: [{ id: 6, name: 'fabric' }] },
      color: 'green',
    } as LibraryItem;
    expect(itemColor(photo)).toBe('green');
    expect(itemTopics(photo).map((t) => t.name)).toEqual(['look']);
    expect(itemColor(doc)).toBe('blue');
    expect(itemTopics(doc).map((t) => t.name)).toEqual(['fabric']);
    expect(itemColor({} as LibraryItem)).toBe('');
  });

  it('passes the delta to LabelLibraryItems', async () => {
    const request = labelLibraryItemsRequest([file(7)], [3], colorLabelDelta(''));
    await labelLibraryItems(request);
    expect(labelItems).toHaveBeenCalledWith(request);
  });
});

describe('inline folder creation', () => {
  it('puts the name tile before existing folders', () => {
    expect(newFolderFirst('new', ['lookbook', 'test', 'file'])).toEqual([
      'new',
      'lookbook',
      'test',
      'file',
    ]);
  });

  it('keeps the existing order when cancelled', () => {
    expect(newFolderFirst(null, ['lookbook', 'file'])).toEqual(['lookbook', 'file']);
  });
});
