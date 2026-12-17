import { QueryClient } from '@tanstack/react-query';
import type { SheetContentQuery } from 'components/managers/tasks/task-detail/file-view/sheet-source';
import { describe, expect, it, vi } from 'vitest';
import { filesKeys } from './useFiles';
import { createLibrarySheetSource, librarySheetSessionKey } from './useLibrarySheetSource';

const query = {
  data: undefined,
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
} as unknown as SheetContentQuery;

const saved = {
  conflict: false,
  currentSha256: 'sha-next',
  lastEditedBy: 'anna',
  lastEditedAt: '2026-12-10T10:00:00Z',
  sizeBytes: 12,
};

describe('library sheet source', () => {
  it('updates content cache and invalidates file views after save', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.fn();
    const service = {
      getContent: vi.fn(),
      saveContent: vi.fn().mockResolvedValue(saved),
    };
    const source = createLibrarySheetSource({
      fileId: 17,
      writable: true,
      query,
      queryClient,
      service,
      invalidate,
    });

    await expect(
      source.save({ content: 'bmV4dA==', baseSha256: 'sha-base', force: false }),
    ).resolves.toEqual(saved);
    expect(queryClient.getQueryData(filesKeys.content(17))).toEqual({
      content: 'bmV4dA==',
      tooLarge: false,
      sha256: 'sha-next',
      lastEditedBy: 'anna',
      lastEditedAt: '2026-12-10T10:00:00Z',
    });
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('leaves the cached base untouched on conflict', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.fn();
    const base = {
      content: 'YmFzZQ==',
      tooLarge: false,
      sha256: 'sha-base',
      lastEditedBy: '',
      lastEditedAt: '',
    };
    queryClient.setQueryData(filesKeys.content(17), base);
    const conflict = { ...saved, conflict: true, currentSha256: 'sha-theirs' };
    const source = createLibrarySheetSource({
      fileId: 17,
      writable: true,
      query,
      queryClient,
      service: {
        getContent: vi.fn(),
        saveContent: vi.fn().mockResolvedValue(conflict),
      },
      invalidate,
    });

    await expect(
      source.save({ content: 'bWluZQ==', baseSha256: 'sha-base', force: false }),
    ).resolves.toEqual(conflict);
    expect(queryClient.getQueryData(filesKeys.content(17))).toEqual(base);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stays read only when writing is disabled', async () => {
    const upload = vi.fn();
    const saveContent = vi.fn();
    const source = createLibrarySheetSource({
      fileId: 17,
      writable: false,
      query,
      queryClient: new QueryClient(),
      service: {
        getContent: vi.fn(),
        saveContent,
      },
      upload,
    });

    expect(source.sessionKey).toBe(librarySheetSessionKey(17));
    expect(source.writable).toBe(false);
    await expect(
      source.save({ content: 'bWluZQ==', baseSha256: 'sha-base', force: false }),
    ).rejects.toThrow('no upload right');
    await expect(source.saveAsCopy(new File(['x'], 'copy.csv'))).rejects.toThrow('no upload right');
    expect(saveContent).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
});
