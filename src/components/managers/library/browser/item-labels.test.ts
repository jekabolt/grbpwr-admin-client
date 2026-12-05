import { beforeEach, describe, expect, it, vi } from 'vitest';
import { labelLibraryItems } from '../api/library';
import {
  addTopicLabelDelta,
  colorLabelDelta,
  labelLibraryItemsRequest,
  newTopicLabelDelta,
  removeTopicLabelDelta,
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

  it('skips media in a mixed bulk payload', () => {
    expect(
      labelLibraryItemsRequest(
        [file(7), media(7), file(8), file(7)],
        [3, 4, 3],
        addTopicLabelDelta(9),
      ),
    ).toMatchObject({ fileIds: [7, 8], folderIds: [3, 4], addTopicIds: [9] });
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
