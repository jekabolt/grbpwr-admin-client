import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  FileTopic,
  LabelLibraryItemsRequest,
  ListFileTopicsResponse,
} from 'api/proto-http/admin';
import { filesService } from 'components/managers/files/api/filesService';
import { filesKeys } from 'components/managers/files/hooks/useFiles';
import { mediaKeys } from 'components/managers/media/utils/useMediaQuery';
import {
  copyLibraryFileToMedia,
  createLibraryFolder,
  deleteLibraryFolder,
  labelLibraryItems,
  moveLibraryFolder,
  moveLibraryItems,
  renameLibraryFolder,
} from '../api/library';
import { refOf, type LibraryFolder, type LibraryItem, type LibraryRef } from '../api/types';
import { libraryKeys } from './keys';

type CachedLibraryPage = { items: LibraryItem[] };
type CachedLibraryList = InfiniteData<CachedLibraryPage, number>;

export type LabelItemsVariables = {
  request: LabelLibraryItemsRequest;
  /** Full topic rows let the optimistic file cache show an added chip immediately. */
  topics: FileTopic[];
};

let temporaryTopicId = -1;

function topicStub(id: number, name: string): FileTopic {
  return {
    id,
    name,
    filesCount: 0,
    description: undefined,
    kind: undefined,
    startsAt: undefined,
    endsAt: undefined,
    archived: false,
  };
}

function nextTopicIds(current: number[], request: LabelLibraryItemsRequest, added: number[]) {
  const removed = new Set(request.removeTopicIds ?? []);
  return [
    ...new Set([
      ...current.filter((id) => !removed.has(id)),
      ...(request.addTopicIds ?? []),
      ...added,
    ]),
  ];
}

/** Applies one optimistic label delta to every loaded folder/list query. */
function applyLabels(qc: QueryClient, request: LabelLibraryItemsRequest, addedTopics: FileTopic[]) {
  const folderIds = new Set(request.folderIds ?? []);
  if (folderIds.size) {
    qc.setQueriesData<LibraryFolder[]>({ queryKey: [...libraryKeys.all, 'folders'] }, (old) =>
      old?.map((folder) => {
        const id = folder.id ?? 0;
        if (!folderIds.has(id)) return folder;
        return {
          ...folder,
          color: request.setColor ? request.color ?? '' : folder.color,
          topicIds: nextTopicIds(
            folder.topicIds ?? [],
            request,
            addedTopics.flatMap((topic) => (topic.id ? [topic.id] : [])),
          ),
        };
      }),
    );
  }

  const fileIds = new Set(request.fileIds ?? []);
  const mediaIds = new Set(request.mediaIds ?? []);
  if (!fileIds.size && !mediaIds.size) return;
  const addedById = new Map(
    addedTopics.flatMap((topic) => (topic.id ? ([[topic.id, topic]] as const) : [])),
  );
  const relabel = (color: string | undefined, topics: FileTopic[] | undefined) => {
    const ids = nextTopicIds(
      (topics ?? []).flatMap((topic) => (topic.id ? [topic.id] : [])),
      request,
      [...addedById.keys()],
    );
    const current = new Map(
      (topics ?? []).flatMap((topic) => (topic.id ? ([[topic.id, topic]] as const) : [])),
    );
    return {
      color: request.setColor ? request.color ?? '' : color,
      topics: ids.flatMap((id) => {
        const topic = current.get(id) ?? addedById.get(id);
        return topic ? [topic] : [];
      }),
    };
  };
  qc.setQueriesData<CachedLibraryList>({ queryKey: libraryKeys.lists() }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => {
          const ref = refOf(item);
          if (ref?.source === 'media' && mediaIds.has(ref.id)) {
            return { ...item, ...relabel(item.color, item.topics) };
          }
          if (ref?.source !== 'file' || !fileIds.has(ref.id) || !item.file) return item;
          return { ...item, file: { ...item.file, ...relabel(item.file.color, item.file.topics) } };
        }),
      })),
    };
  });
}

/**
 * Updates the cached tag lists: drops `removedIds`, adds `addedTopics`, and moves the added and
 * `touchedIds` tags to the front — the server lists tags by last use, newest first.
 */
function applyTopicDictionary(
  qc: QueryClient,
  removedIds: number[],
  addedTopics: FileTopic[],
  touchedIds: number[] = [],
) {
  const removed = new Set(removedIds);
  qc.setQueriesData<ListFileTopicsResponse>({ queryKey: [...filesKeys.all, 'topics'] }, (old) => {
    if (!old) return old;
    const topics = new Map(
      (old.topics ?? []).flatMap((topic) =>
        topic.id && !removed.has(topic.id) ? ([[topic.id, topic]] as const) : [],
      ),
    );
    for (const topic of addedTopics) {
      if (topic.id) topics.set(topic.id, topic);
    }
    const frontIds = new Set([
      ...addedTopics.flatMap((topic) => (topic.id ? [topic.id] : [])),
      ...touchedIds,
    ]);
    const front = [...frontIds].flatMap((id) => {
      const topic = topics.get(id);
      return topic ? [topic] : [];
    });
    const rest = [...topics.values()].filter((topic) => !frontIds.has(topic.id ?? 0));
    return { ...old, topics: [...front, ...rest] };
  });
}

/**
 * Refreshes the library and the two old screens' caches: a move, a copy or a folder change is
 * visible on the media and files screens too until C3 retires them.
 */
export function invalidateLibrary(qc: QueryClient): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: libraryKeys.all }),
    qc.invalidateQueries({ queryKey: mediaKeys.all }),
    qc.invalidateQueries({ queryKey: filesKeys.all }),
  ]).then(() => undefined);
}

export function useLibraryMutations() {
  const qc = useQueryClient();
  const onSuccess = () => invalidateLibrary(qc);

  const createFolder = useMutation({
    mutationFn: (v: { parentId: number; name: string }) => createLibraryFolder(v.parentId, v.name),
    onSuccess,
  });
  const renameFolder = useMutation({
    mutationFn: (v: { id: number; name: string }) => renameLibraryFolder(v.id, v.name),
    onSuccess,
  });
  // A file's name. UpdateLibraryFile REPLACES the topic set, so the file's own full set goes along.
  const renameFile = useMutation({
    mutationFn: (v: { id: number; fileName: string; topicIds: number[] }) =>
      filesService.updateFile({ ...v, newTopics: [] }),
    onSuccess,
  });
  const moveFolder = useMutation({
    mutationFn: (v: { id: number; newParentId: number }) => moveLibraryFolder(v.id, v.newParentId),
    onSuccess,
  });
  const deleteFolder = useMutation({
    mutationFn: (v: { id: number }) => deleteLibraryFolder(v.id),
    onSuccess,
  });
  const labelItems = useMutation({
    mutationFn: (v: LabelItemsVariables) => labelLibraryItems(v.request),
    onMutate: (v) => {
      const byId = new Map(
        v.topics.flatMap((topic) => (topic.id ? ([[topic.id, topic]] as const) : [])),
      );
      const existing = (v.request.addTopicIds ?? []).flatMap((id) => {
        const topic = byId.get(id);
        return topic ? [topic] : [];
      });
      const temporary = (v.request.newTopics ?? []).map((name) =>
        topicStub(temporaryTopicId--, name),
      );
      applyLabels(qc, v.request, [...existing, ...temporary]);
      applyTopicDictionary(qc, [], temporary, [
        ...(v.request.addTopicIds ?? []),
        ...(v.request.removeTopicIds ?? []),
      ]);
      return { temporary };
    },
    onSuccess: (response, v, context) => {
      if (!context?.temporary.length) return;
      const resolved = (response.newTopicIds ?? []).flatMap((id, i) =>
        id > 0 ? [topicStub(id, v.request.newTopics?.[i] ?? '')] : [],
      );
      applyLabels(
        qc,
        {
          ...v.request,
          addTopicIds: [
            ...(v.request.addTopicIds ?? []),
            ...resolved.map((topic) => topic.id ?? 0),
          ],
          newTopics: undefined,
          removeTopicIds: [
            ...(v.request.removeTopicIds ?? []),
            ...context.temporary.map((topic) => topic.id ?? 0),
          ],
        },
        resolved,
      );
      applyTopicDictionary(
        qc,
        context.temporary.map((topic) => topic.id ?? 0),
        resolved,
      );
    },
    onSettled: () => invalidateLibrary(qc),
  });
  const moveItems = useMutation({
    mutationFn: (v: { refs: LibraryRef[]; folderId: number }) =>
      moveLibraryItems(v.refs, v.folderId),
    onSuccess,
  });
  const copyToMedia = useMutation({
    mutationFn: (v: { fileId: number }) => copyLibraryFileToMedia(v.fileId),
    onSuccess,
  });

  return {
    createFolder,
    renameFolder,
    renameFile,
    moveFolder,
    deleteFolder,
    labelItems,
    moveItems,
    copyToMedia,
  };
}
