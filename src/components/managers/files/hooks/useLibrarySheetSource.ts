import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { uploadLibraryFile } from 'components/managers/tasks/hooks/useTaskAttachmentIntake';
import type {
  SheetContentQuery,
  SheetEditorSource,
  SheetFileContent,
  SheetFileSave,
  SheetSaveInput,
} from 'components/managers/tasks/task-detail/file-view/sheet-source';
import { useMemo } from 'react';
import { filesService } from '../api/filesService';
import { filesKeys, invalidateFileViews, useLibraryFileContent } from './useFiles';

type LibrarySheetService = {
  getContent: (fileId: number) => Promise<SheetFileContent>;
  saveContent: (
    input: SheetSaveInput & { fileId: number },
  ) => Promise<SheetFileSave & { sizeBytes: number }>;
};

type LibrarySheetSourceOptions = {
  fileId: number;
  writable: boolean;
  query: SheetContentQuery;
  queryClient: QueryClient;
  service?: LibrarySheetService;
  upload?: (file: File) => Promise<number>;
  invalidate?: (queryClient: QueryClient) => void;
};

export const librarySheetSessionKey = (fileId: number) => `lib:${fileId}`;

/** Factory kept outside React so cache and conflict behavior can be tested without a DOM. */
export function createLibrarySheetSource({
  fileId,
  writable,
  query,
  queryClient,
  service = filesService,
  upload = uploadLibraryFile,
  invalidate = invalidateFileViews,
}: LibrarySheetSourceOptions): SheetEditorSource {
  return {
    sessionKey: librarySheetSessionKey(fileId),
    query,
    writable,
    save: async (input) => {
      if (!writable) throw new Error('no upload right');
      const saved = await service.saveContent({ fileId, ...input });
      if (!saved.conflict) {
        queryClient.setQueryData<SheetFileContent>(filesKeys.content(fileId), {
          content: input.content,
          tooLarge: false,
          sha256: saved.currentSha256,
          lastEditedBy: saved.lastEditedBy,
          lastEditedAt: saved.lastEditedAt,
        });
        invalidate(queryClient);
      }
      return saved;
    },
    readLatest: async () => {
      const fresh = await service.getContent(fileId);
      queryClient.setQueryData(filesKeys.content(fileId), fresh);
      invalidate(queryClient);
      return fresh;
    },
    saveAsCopy: async (copy) => {
      if (!writable) throw new Error('no upload right');
      await upload(copy);
      invalidate(queryClient);
    },
    copySuccessText: 'copy saved',
  };
}

export function useLibrarySheetSource(fileId: number, writable: boolean): SheetEditorSource {
  const query = useLibraryFileContent(fileId, true);
  const queryClient = useQueryClient();
  return useMemo(
    () => createLibrarySheetSource({ fileId, writable, query, queryClient }),
    [fileId, query, queryClient, writable],
  );
}
