import type { UseQueryResult } from '@tanstack/react-query';

export type SheetFileContent = {
  content: string;
  tooLarge: boolean;
  sha256: string;
  lastEditedBy: string;
  lastEditedAt: string;
};

export type SheetFileSave = {
  conflict: boolean;
  currentSha256: string;
  lastEditedBy: string;
  lastEditedAt: string;
};

export type SheetContentQuery = Pick<
  UseQueryResult<SheetFileContent>,
  'data' | 'isLoading' | 'isError' | 'isFetching' | 'refetch'
>;

export type SheetSaveInput = {
  content: string;
  baseSha256: string;
  force: boolean;
};

/** One sheet editor's storage boundary. Cache work stays with the source that owns its keys. */
export type SheetEditorSource = {
  sessionKey: string;
  query: SheetContentQuery;
  writable: boolean;
  save: (input: SheetSaveInput) => Promise<SheetFileSave>;
  readLatest: () => Promise<SheetFileContent>;
  saveAsCopy: (file: File) => Promise<void>;
  copySuccessText: string;
};
