import { LoadError } from 'components/shared/load-error';
import { usePageSentinel } from 'hooks/usePageSentinel';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { FileAccessSection } from 'components/managers/files/components/file-access-section';
import { useFileTopics, useFilesMutations } from 'components/managers/files/hooks/useFiles';
import { useSharedIds } from 'components/managers/files/shared/useShared';
import { formatBytes } from 'components/managers/files/utils/format';
import {
  downloadMediaOriginals,
  mediaKeys,
  useDeleteManyMedia,
} from 'components/managers/media/utils/useMediaQuery';
import { useIsMobile } from 'components/managers/media/utils/useIsMobile';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import {
  MediaViewer,
  mediaFullListToViewerItems,
  type MediaViewerItem,
  useMediaViewer,
} from 'components/shared/media-viewer/media-viewer';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import type { LibraryFile } from 'api/proto-http/admin';
import { ROUTES, SECTION } from 'constants/routes';
import { useSnackBarStore } from 'lib/stores/store';
import { noteUploadTilesMounted } from 'lib/stores/upload-queue';
import { useDxfThumbBackfill } from 'components/managers/files/hooks/useDxfThumbBackfill';
import { useQueryClient } from '@tanstack/react-query';
import {
  type ChangeEvent,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { generatePath, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AddDoor,
  Button,
  CheckIcon,
  ChevronLeftIcon,
  ConfirmationModal,
  ChevronRightIcon,
  DateScrubber,
  EnterFullScreenIcon,
  GroupLabel,
  Input,
  Loader,
  Placeholder,
  placeholderClass,
  Text,
  Tiles,
  SkeletonBlocks,
  type ScrubMonth,
  useMonthIndex,
} from 'ui';
import {
  DEFAULT_SORT,
  type LibraryFilter,
  type LibraryItem,
  type LibraryKind,
  type LibraryLabelDelta,
  type LibraryRef,
  type LibrarySortKey,
  type RefKey,
  hasLabelTargets,
  itemColor,
  itemTopics,
  labelLibraryItemsRequest,
  makeFilter,
  refKey,
  refOf,
  withoutFolder,
} from '../api/types';
import {
  DEFAULT_LIBRARY_VIEW,
  decodeUrlFilter,
  encodeUrlFilter,
  type LibraryView,
} from '../api/url-filter';
import {
  copyLibraryFileToMedia,
  createLibraryFolderZipLink,
  isPublishableType,
  libraryErrorCode,
  LIBRARY_ERROR_WORD,
} from '../api/library';
import { ItemThumb } from '../components/item-thumb';
import {
  usePendingPictures,
  useReplacePicture,
  withPendingPictures,
} from '../hooks/useReplacePicture';
import { useLibraryFacets } from '../hooks/useLibraryFacets';
import {
  type FolderNode,
  flattenTree,
  folderPath,
  isSystemFolder,
} from '../hooks/useLibraryFolders';
import { useLibraryFolders } from '../hooks/useLibraryFolders';
import { useLibraryItems } from '../hooks/useLibraryItems';
import { invalidateLibrary, useLibraryMutations } from '../hooks/useLibraryMutations';
import { acceptsFile } from '../upload/route';
import { foldersFromInput, splitDrop, type DiskFolder } from '../upload/folder-upload';
import { useScreenFileDrop } from 'lib/file-drop';
import { cn } from 'lib/utility';
import { useLibraryUpload } from '../upload/use-library-upload';
import { DeleteDialog, DeleteFolderDialog, MoveDialog } from './dialogs';
import { libraryKindWord, relativeFolderPath } from './all-inside';
import { FileQuickView } from 'components/managers/files/note/file-quick-view';
import {
  type DragGrab,
  type DragPayload,
  LIBRARY_DRAG_TYPE,
  canDropOn,
  dragPayload,
  encodePayload,
  planDrop,
} from './drag';
import { FilterBox } from './filter-chips';
import { LoadingTiles } from './loading-tiles';
import { activeCount, clearFilters, folderFilterOn } from './filters';
import {
  FolderTile,
  type FolderLoc,
  ItemMenu,
  type ItemMenuActions,
  type LabelTopic,
  NewFolderTile,
  deepCount,
  folderErrorWord,
  locOf,
  newFolderFirst,
} from './folders';
import { Headline } from './headline';
import { FolderTree, readFolderTreeCollapsed, writeFolderTreeCollapsed } from './folder-tree';
import { LibraryListView } from './list-view';
import {
  LONG_PRESS_MS,
  longPressTransition,
  marqueeSelection,
  rangeSelection,
  selectionRect,
  toggleSelection,
  type LongPressState,
  type SelectionPoint,
  type SelectionRect,
} from './selection';
import { SelectionBar } from './selection-bar';
import { FloatingMoveTargets, MoveTarget, UploadRow, UploadTile } from './upload-tiles';
import { LibraryToolbar } from './library-toolbar';
import { useDragAutoScroll } from './use-drag-scroll';

/**
 * The contract between the library page (C1) and the pickers (C2). Frozen in P0 (02-DESIGN §6):
 * C1 may add optional props only.
 */
export type LibraryBrowserProps = {
  mode: 'page' | 'pick';
  accept: 'visual' | 'any';
  kinds?: LibraryKind[]; // field narrowing (showVideos=false, vectorOnly, allowSvg=false)
  sources?: Array<'media' | 'file'>; // notes and label pickers: ['file']
  multiple: boolean;
  selected: LibraryRef[]; // controlled
  onSelectionChange: (refs: LibraryRef[], items: LibraryItem[]) => void;
  onOpen?: (item: LibraryItem) => void;
  targetRatios?: number[]; // same meaning as MediaManager's prop today
  onFilesPicked?: (files: File[]) => void; // if set, drops/picks/paste go to the host (MediaSelector crop path), not the queue
  /** Pick: ⌘V / Ctrl+V uploads the clipboard's files and adds them to the selection. */
  pasteSelects?: boolean;
  /** A hidden review grid must still shield the underlying task from paste and drop. */
  intakePaused?: boolean;
  onUploadPendingChange?: (pending: boolean) => void;
  initialFilter?: Partial<LibraryFilter>;
  filterInUrl?: boolean; // page: true; pick: false
  scrollEl?: HTMLElement | null; // picker dialog scroll container (virtual scroll on coarse pointers)
  /** C1: every loaded row, in list order, whenever it changes (the page's media viewer pages them). */
  onItemsChange?: (items: LibraryItem[]) => void;
  /** C1 for C2: a 1–2 word problem on a tile («not copied»). */
  errors?: Partial<Record<RefKey, string>>;
  /** C1 for C2: tiles being worked on (a copy runs): dimmed, «copying». */
  busyKeys?: RefKey[];
  /** C1 for C2: client-side narrowing of the loaded rows (e.g. printable only). */
  itemFilter?: (item: LibraryItem) => boolean;
  /** Page: tools on the headline row beside the path. */
  headlineTools?: ReactNode;
  /** Page: «note» in the toolbar's + menu. */
  onNewNote?: (folderId: number) => void;
  /** Pick: folders can be picked too (a task attaches them as live links). Controlled. */
  pickFolders?: { selected: number[]; onChange: (ids: number[]) => void };
  /** Pick: «+ upload folder» and dropped folders go to the host with their whole tree. */
  onDiskFolders?: (folders: DiskFolder[]) => void;
};

const SEARCH_DEBOUNCE_MS = 300;
/** The app shell's sticky top bar on the phone: the scrubber pill stays under it. */
const SHELL_BAR = 56;
const NO_MONTHS: ScrubMonth[] = [];
const ITEM_SELECTION_PREFIX = 'item:';
const FOLDER_SELECTION_PREFIX = 'folder:';
const MARQUEE_START_PX = 3;

type MarqueeDrag = {
  pointerId: number;
  origin: SelectionPoint;
  current: SelectionPoint;
  base: Set<string>;
  additive: boolean;
  active: boolean;
};

/** The host's field narrowing wins: a URL or initial kind outside it is dropped. */
function narrowKinds(asked: LibraryKind[], allowed: LibraryKind[] | undefined): LibraryKind[] {
  if (!allowed?.length) return asked;
  if (!asked.length) return allowed;
  const both = asked.filter((k) => allowed.includes(k));
  return both.length ? both : allowed;
}

/** Files of a drop; a dropped folder is refused, as everywhere else in the app. */
function droppedFiles(dt: DataTransfer): { files: File[]; folders: number } {
  const items = Array.from(dt.items ?? []);
  let folders = 0;
  const files: File[] = [];
  if (!items.length) return { files: Array.from(dt.files ?? []), folders };
  for (const item of items) {
    if (item.kind !== 'file') continue;
    if (item.webkitGetAsEntry?.()?.isDirectory) {
      folders += 1;
      continue;
    }
    const f = item.getAsFile();
    if (f) files.push(f);
  }
  return { files, folders };
}

/** Starts the browser's own download of a plain GET link (the zip link carries its token). */
function downloadLink(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function saveFile(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const itemSelectionKey = (ref: LibraryRef) => `${ITEM_SELECTION_PREFIX}${refKey(ref)}`;
const folderSelectionKey = (id: number) => `${FOLDER_SELECTION_PREFIX}${id}`;
const pointerPoint = (event: PointerEvent): SelectionPoint => ({
  x: event.clientX,
  y: event.clientY,
});

function domRect(rect: DOMRect): SelectionRect {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

/**
 * The unified library: folder rail, server filters, sort and view, the grid, selection, upload.
 * `page` adds the path headline, select mode with move / download / delete, and folder edits;
 * `pick` is the same browser inside a picker (filters in local state, clicks select).
 */
export function LibraryBrowser({
  mode,
  accept,
  kinds,
  sources,
  multiple,
  selected,
  onSelectionChange,
  onOpen,
  targetRatios,
  onFilesPicked,
  pasteSelects = false,
  intakePaused = false,
  onUploadPendingChange,
  pickFolders,
  onDiskFolders,
  initialFilter,
  filterInUrl = false,
  scrollEl,
  onItemsChange,
  errors,
  busyKeys,
  itemFilter,
  headlineTools,
  onNewNote,
}: LibraryBrowserProps) {
  const page = mode === 'page';
  const phone = useIsMobile();
  const [treeCollapsed, setTreeCollapsed] = useState(readFolderTreeCollapsed);
  const coarsePointer = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches,
    [],
  );
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { showMessage } = useSnackBarStore();
  const { canWrite } = usePermissions();
  const mayWrite = canWrite(SECTION.media) || canWrite(SECTION.files);
  const [params, setParams] = useSearchParams();

  // ---- filter state: the URL on the page, local in a picker ----
  const fromUrl = useCallback(
    (p: URLSearchParams) => {
      const u = filterInUrl
        ? decodeUrlFilter(p)
        : { filter: {}, sort: DEFAULT_SORT, view: DEFAULT_LIBRARY_VIEW };
      return { filter: makeFilter({ ...initialFilter, ...u.filter }), sort: u.sort, view: u.view };
    },
    [filterInUrl, initialFilter],
  );
  const [state, setState] = useState(() => fromUrl(params));
  const [search, setSearch] = useState(state.filter.search);
  const lastWritten = useRef(params.toString());

  useEffect(() => {
    const t = window.setTimeout(() => {
      setState((s) => (s.filter.search === search ? s : { ...s, filter: { ...s.filter, search } }));
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [search]);

  // A link, the menu or «back» changed the URL under the browser: read it again.
  useEffect(() => {
    if (!filterInUrl) return;
    const now = params.toString();
    if (now === lastWritten.current) return;
    lastWritten.current = now;
    const next = fromUrl(params);
    setState(next);
    setSearch(next.filter.search);
  }, [filterInUrl, params, fromUrl]);

  useEffect(() => {
    if (!filterInUrl) return;
    const next = encodeUrlFilter(state.filter, state.sort, params, state.view);
    const str = next.toString();
    if (str === params.toString()) return;
    lastWritten.current = str;
    setParams(next, { replace: true });
  }, [filterInUrl, state, params, setParams]);

  const setFilter = useCallback((next: LibraryFilter) => {
    setState((s) => ({ ...s, filter: next }));
    setSearch((q) => (next.search !== q ? next.search : q));
  }, []);
  const setSort = (sort: LibrarySortKey) => setState((s) => ({ ...s, sort }));
  const view: LibraryView = page ? state.view : DEFAULT_LIBRARY_VIEW;
  const setView = (next: LibraryView) => setState((s) => ({ ...s, view: next }));

  const kindsKey = (kinds ?? []).join(',');
  const sourcesKey = (sources ?? []).join(',');
  const narrowed =
    activeCount(state.filter) > 0 || !!state.filter.search.trim() || folderFilterOn(state.filter);
  const loc = locOf(state.filter);
  // The rows a filter or a search can reach: everything at the top, the folder and its
  // subfolders inside one. Facets count over this scope.
  const deepFilter = useMemo(
    () =>
      makeFilter({
        ...state.filter,
        accept,
        kinds: narrowKinds(state.filter.kinds, kinds),
        sources: sources?.length ? sources : state.filter.sources,
        includeSubfolders: state.filter.folderId > 0,
      }),
    // `kinds` / `sources` arrive as fresh literals from hosts; their content is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.filter, accept, kindsKey, sourcesKey],
  );
  // The listed rows. Unnarrowed, a place shows its own rows (the top: unfiled) under its folder
  // tiles; a filter or a search lists every match in the scope, folders included.
  const filter = useMemo(() => {
    if (view === 'all') {
      return makeFilter({
        ...deepFilter,
        noFolder: loc === 'unfiled',
        includeSubfolders: typeof loc === 'number',
      });
    }
    return narrowed
      ? deepFilter
      : makeFilter({
          ...deepFilter,
          noFolder: deepFilter.noFolder || loc === 'all',
          includeSubfolders: false,
        });
  }, [deepFilter, narrowed, loc, view]);
  const sort = state.sort;

  // ---- data ----
  const list = useLibraryItems(filter, sort);
  const { hasNextPage, isFetchingNextPage } = list;
  const busySet = useMemo(() => new Set(busyKeys ?? []), [busyKeys]);
  const facets = useLibraryFacets(deepFilter).data;
  // The scrubber indexes the listed rows, so its months come from the list's own filter.
  const listFacets = useLibraryFacets(filter).data;
  const months = listFacets?.months ?? NO_MONTHS;
  const folderFilter = useMemo(() => withoutFolder(filter), [filter]);
  const folders = useLibraryFolders(folderFilter);
  const { tree, byId } = folders;
  // The content tree keeps the active narrowing for tiles and the phone row. Desktop navigation
  // is the whole library, so system and otherwise filtered folders never disappear from the rail.
  const wholeLibraryFilter = useMemo(() => makeFilter(), []);
  const wholeLibraryFolders = useLibraryFolders(wholeLibraryFilter, { enabled: page });
  const libraryTree = page ? wholeLibraryFolders.tree : tree;
  const libraryById = page ? wholeLibraryFolders.byId : byId;

  // ---- shared: the shared list's ids narrow the rows on the client ----
  // Inside a link-shared folder everything is shared through it, so the narrowing stops there.
  const sharedQuery = useSharedIds(state.filter.shared);
  const sharedIds = sharedQuery.data;
  const insideShared =
    typeof loc === 'number' &&
    !!sharedIds &&
    folderPath(libraryById, loc).some((n) => sharedIds.folders.has(n.id));
  const sharedOn = state.filter.shared && !insideShared;
  const listItemFilter = useMemo(() => {
    if (!sharedOn) return itemFilter;
    return (item: LibraryItem) => {
      if (itemFilter && !itemFilter(item)) return false;
      const ref = refOf(item);
      return !!sharedIds && ref?.source === 'file' && sharedIds.files.has(ref.id);
    };
  }, [sharedOn, sharedIds, itemFilter]);
  const items = useMemo(
    () => (listItemFilter ? list.items.filter(listItemFilter) : list.items),
    [list.items, listItemFilter],
  );
  useDxfThumbBackfill(
    useMemo(() => items.map((i) => i.file), [items]),
    mayWrite,
  );
  const mutations = useLibraryMutations();
  const [processed, setProcessed] = useState(0);
  const deleting = useRef(false);
  const deleteMedia = useDeleteManyMedia(setProcessed);
  const { deleteFile, invalidate: refreshFiles } = useFilesMutations({ deferDeleteRefresh: true });

  useEffect(() => {
    onItemsChange?.(items);
  }, [items, onItemsChange]);

  const showTags = accept === 'any' && (!sources?.length || sources.includes('file'));
  const showAccess =
    accept === 'any' &&
    (!sources?.length || (sources.includes('file') && sources.includes('media')));

  // ---- selection ----
  const known = useRef(new Map<RefKey, LibraryItem>());
  useEffect(() => {
    for (const item of items) {
      const ref = refOf(item);
      if (ref) known.current.set(refKey(ref), item);
    }
  }, [items]);
  const selectedKeys = useMemo(() => new Set(selected.map(refKey)), [selected]);
  // An upload settles after the selection may have moved on: it adds to the latest one.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const emit = useCallback(
    (refs: LibraryRef[]) => {
      const picked = refs
        .map((r) => known.current.get(refKey(r)))
        .filter((i): i is LibraryItem => !!i);
      onSelectionChange(refs, picked);
    },
    [onSelectionChange],
  );
  const toggle = useCallback(
    (item: LibraryItem) => {
      const ref = refOf(item);
      if (!ref) return;
      const key = refKey(ref);
      known.current.set(key, item);
      if (!multiple) {
        emit(selectedKeys.has(key) ? [] : [ref]);
        return;
      }
      emit(selectedKeys.has(key) ? selected.filter((r) => refKey(r) !== key) : [...selected, ref]);
    },
    [multiple, selected, selectedKeys, emit],
  );
  // Folders travel with selected rows in one drag or move.
  const [selectedFolders, setSelectedFolders] = useState<number[]>([]);
  const selectionAnchor = useRef<string | null>(null);
  const exitSelect = useCallback(() => {
    selectionAnchor.current = null;
    setSelectedFolders([]);
    emit([]);
  }, [emit]);
  // Pick mode: «open» on a tile previews it without choosing it (host's onOpen, else our viewer).
  const viewer = useMediaViewer();
  const pressFired = useRef(false);
  const viewerMedia = useMemo(() => items.flatMap((i) => (i.media ? [i.media] : [])), [items]);
  const pendingPictures = usePendingPictures();
  // Picture FILES join the media in the viewer, after them (pick mode only); every other file —
  // a video too — opens the one file window.
  const viewerFiles = useMemo(
    () =>
      page
        ? []
        : items.flatMap((i) => (i.file && viewerKindOf(i.file) === 'image' ? [i.file] : [])),
    [items, page],
  );
  const viewerItems = useMemo<MediaViewerItem[]>(
    () => [
      ...withPendingPictures(mediaFullListToViewerItems(viewerMedia), pendingPictures),
      ...viewerFiles.map((f) => ({
        src: f.url ?? '',
        thumbnail: f.previewUrl || undefined,
        type: viewerKindOf(f) ?? undefined,
        alt: f.fileName ?? '',
      })),
    ],
    [viewerMedia, pendingPictures, viewerFiles],
  );
  // «open» on any file but a picture: the one file window over the picker (`FileQuickView`).
  const [quick, setQuick] = useState<LibraryFile | null>(null);
  /** Whether «open» has anything to show for the item: every file has its window. */
  const canPreview = (item: LibraryItem) => !!onOpen || !!item.media || !!item.file?.id;
  const replacePicture = useReplacePicture();
  const preview = (item: LibraryItem) => {
    if (onOpen) return onOpen(item);
    if (item.media) {
      const at = viewerItems.findIndex((v) => v.meta?.id === item.media?.id);
      if (at >= 0) viewer.openAt(at);
      else showMessage('preview unavailable', 'error');
      return;
    }
    const f = item.file;
    if (!f) return;
    const at = viewerFiles.findIndex((v) => v.id === f.id);
    if (at >= 0) viewer.openAt(viewerItems.length - viewerFiles.length + at);
    else setQuick(f);
  };
  const selectedItems = selected
    .map((r) => known.current.get(refKey(r)))
    .filter((i): i is LibraryItem => !!i);

  // ---- upload ----
  // A photo uploaded here stays private until someone makes it public; a picture slot needs the
  // public media at once, so only a visual host keeps the media doors.
  const uploader = useLibraryUpload({
    folderId: typeof loc === 'number' ? loc : 0,
    as: accept === 'visual' ? 'auto' : 'document',
  });
  // A completed transfer still needs to move into its folder and join the draft.
  const pendingSelection = pasteSelects && uploader.pending.some((item) => item.state !== 'fail');
  useEffect(() => {
    onUploadPendingChange?.(pendingSelection);
  }, [pendingSelection, onUploadPendingChange]);
  const canUpload = !!onFilesPicked || mayWrite;
  const newNoteHere = onNewNote ? () => onNewNote(typeof loc === 'number' ? loc : 0) : undefined;
  const pickerRef = useRef<HTMLInputElement>(null);
  const selectUploaded = useCallback(
    (refs: LibraryRef[]) => {
      if (page || !pasteSelects || !refs.length) return;
      const have = new Set(selectedRef.current.map(refKey));
      const added = refs.filter((r) => !have.has(refKey(r)));
      if (!added.length) return;
      const next = multiple ? [...selectedRef.current, ...added] : added.slice(-1);
      selectedRef.current = next;
      emit(next);
    },
    [page, pasteSelects, multiple, emit],
  );
  const retryUpload = (key: string) => {
    if (canUpload) void uploader.retry(key).then(selectUploaded);
  };
  const intake = useCallback(
    (files: File[], folders = 0) => {
      if (folders) showMessage('no folders', 'error');
      const ok = files.filter((f) => acceptsFile(f, accept));
      if (ok.length < files.length) showMessage(`${files.length - ok.length} refused`, 'error');
      if (!ok.length) return;
      if (onFilesPicked) onFilesPicked(ok);
      else if (mayWrite) {
        void uploader.upload(ok).then(selectUploaded);
      }
    },
    [accept, onFilesPicked, mayWrite, uploader, showMessage, selectUploaded],
  );
  usePasteFiles(
    {
      claims: true,
      accepts: !intakePaused && (page || pasteSelects),
      accept: accept === 'visual' ? 'media+svg' : 'any',
    },
    (files) => intake(files),
  );
  // The grid shows every upload as a tile: the queue's job toast stays quiet meanwhile.
  useEffect(() => (!onFilesPicked ? noteUploadTilesMounted() : undefined), [onFilesPicked]);
  // Tiles dragged inside the library (onto a folder or a crumb): what the drag carries.
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const draggingRef = useRef<DragPayload | null>(null);
  const endDrag = useCallback(() => {
    draggingRef.current = null;
    setDragging(null);
  }, []);
  useEffect(() => {
    if (!dragging) return;
    // A moved tile leaves the list, and an unmounted source never gets its dragend.
    // A crumb that opened its folder mid-drag can unmount the source too; then the drag ends
    // with no event at all, and the first mouse move with no button held says it is over.
    const moved = (e: MouseEvent) => {
      if (e.buttons === 0) endDrag();
    };
    document.addEventListener('dragend', endDrag, true);
    document.addEventListener('drop', endDrag);
    document.addEventListener('mousemove', moved);
    return () => {
      document.removeEventListener('dragend', endDrag, true);
      document.removeEventListener('drop', endDrag);
      document.removeEventListener('mousemove', moved);
    };
  }, [dragging, endDrag]);
  // A drop anywhere in the window uploads here (or picks, in a picker): lib/file-drop draws the
  // one window-wide placeholder. Tiles dragged inside the library carry no files and pass by.
  useScreenFileDrop({
    enabled: canUpload,
    label: onFilesPicked ? 'pick' : 'upload',
    onFiles: (files) => {
      if (!intakePaused) intake(files);
    },
    onDataTransfer: (dt) => {
      if (intakePaused) return;
      if (onDiskFolders) {
        const split = splitDrop(dt);
        intake(split.files);
        if (split.folderCount)
          void split.folders.then(onDiskFolders, () => showMessage('folder not read', 'error'));
        return;
      }
      const { files, folders: dirs } = droppedFiles(dt);
      intake(files, dirs);
    },
  });
  const openPicker = () => pickerRef.current?.click();
  const folderPickerRef = useRef<HTMLInputElement>(null);

  // ---- infinite scroll ----
  const setSentinel = usePageSentinel(list, list.items.length, scrollEl);

  // ---- scrubber (touch only; the primitive renders nothing on a fine pointer) ----
  const gridRef = useRef<HTMLDivElement>(null);
  const selectionSurfaceRef = useRef<HTMLDivElement>(null);
  const marqueePointerY = useRef(-1);
  const scroller: HTMLElement | null = page
    ? ((typeof document !== 'undefined' ? document.scrollingElement : null) as HTMLElement | null)
    : scrollEl ?? null;
  // A folder or an upload can add a second toolbar row. Keep month jumps below it.
  const toolsRef = useRef<HTMLDivElement>(null);
  const [toolsBottom, setToolsBottom] = useState(SHELL_BAR);
  useEffect(() => {
    const tools = toolsRef.current;
    if (!page || !tools) return;
    const measure = () => {
      const style = getComputedStyle(tools);
      setToolsBottom(
        style.position === 'sticky' ? parseFloat(style.top) + tools.offsetHeight : SHELL_BAR,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tools);
    return () => observer.disconnect();
  }, [page, phone]);
  const insetTop = page ? toolsBottom : 0;
  const topHot = useDragAutoScroll(!!dragging, scroller);
  const monthIndex = useMonthIndex(months);
  const viewTop = useCallback(
    () =>
      !scroller || scroller === document.scrollingElement
        ? 0
        : scroller.getBoundingClientRect().top,
    [scroller],
  );
  // The shell nav is fixed on every width, so the targets sit below it, not only on the phone.
  const targetsMinTop = useCallback(() => viewTop() + (page ? SHELL_BAR : 0), [viewTop, page]);
  const tiles = () =>
    Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[data-offset]') ?? []);
  const labelAt = () => {
    const top = viewTop() + insetTop;
    const el = tiles().find((e) => e.getBoundingClientRect().bottom > top);
    return monthIndex.monthAt(el ? Number(el.dataset.offset) : 0);
  };
  // The initial jump is clamped to the loaded grid. Once the requested tile
  // mounts, align it below the toolbar unless the user has moved on.
  const pendingMonth = useRef<number | null>(null);
  useEffect(() => {
    const cancel = () => {
      pendingMonth.current = null;
    };
    if (!scroller || view === 'list' || sort !== 'new') return cancel;
    const events = ['pointerdown', 'wheel', 'keydown', 'touchmove'] as const;
    for (const event of events) document.addEventListener(event, cancel, true);
    return () => {
      cancel();
      for (const event of events) document.removeEventListener(event, cancel, true);
    };
  }, [filter, sort, scroller, view]);
  useEffect(() => {
    const offset = pendingMonth.current;
    if (offset === null || !scroller) return;
    if (list.isError) {
      pendingMonth.current = null;
      return;
    }
    const tile = gridRef.current?.querySelector<HTMLElement>(`[data-offset="${offset}"]`);
    if (!tile) return;
    pendingMonth.current = null;
    scroller.scrollTop += tile.getBoundingClientRect().top - viewTop() - insetTop;
  }, [items, scroller, viewTop, insetTop, list.isError]);
  const offsetToScrollTop = (offset: number) => {
    const els = tiles();
    if (!els.length || !scroller) return 0;
    const first = els[0].getBoundingClientRect();
    const cols = Math.max(
      1,
      els.filter((e) => Math.abs(e.getBoundingClientRect().top - first.top) < 2).length,
    );
    const next = els[cols]?.getBoundingClientRect();
    const rowH = next ? next.top - first.top : first.height;
    const base = first.top - viewTop() + scroller.scrollTop;
    return Math.max(0, base + Math.floor(offset / cols) * rowH - insetTop);
  };

  // ---- folder and item actions ----
  const go = (next: FolderLoc) =>
    setFilter({
      ...state.filter,
      folderId: typeof next === 'number' ? next : 0,
      noFolder: next === 'unfiled',
      includeSubfolders: false,
    });
  const createFolder = mayWrite
    ? (name: string) =>
        mutations.createFolder.mutateAsync({
          parentId: typeof loc === 'number' ? loc : 0,
          name,
        })
    : undefined;
  const [moving, setMoving] = useState<{ folder?: FolderNode } | null>(null);
  const [sharing, setSharing] = useState<FolderNode | null>(null);
  const [deleteIncomplete, setDeleteIncomplete] = useState(false);
  const [deletingItems, setDeletingItems] = useState<LibraryItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  /** Bulk `make public`: files done of the run's total; null when nothing runs. */
  const [publishing, setPublishing] = useState<{ done: number; total: number } | null>(null);
  const mayPublish = canWrite(SECTION.media);
  // Media rows and published files are public already; a file the server cannot copy is
  // skipped silently.
  const publishable = selectedItems.filter(
    (i) =>
      !i.media &&
      !!i.ref?.id &&
      !((i.file?.publicMediaId ?? 0) > 0) &&
      isPublishableType(i.contentType ?? i.file?.contentType),
  );

  const moveTo = async (folderId: number) => {
    if (!moving) return;
    setBusy(true);
    try {
      if (moving.folder) {
        await mutations.moveFolder.mutateAsync({ id: moving.folder.id, newParentId: folderId });
        showMessage(`moved · ${libraryById.get(folderId)?.name ?? 'top'}`, 'success');
      } else {
        const payload = { refs: selected, folderIds: selectedFolders };
        if (!canDropOn(payload, folderId, parentOf)) {
          showMessage(LIBRARY_ERROR_WORD.folder_cycle, 'error');
          return;
        }
        const n = await movePayload(payload, folderId);
        showMessage(`moved ${n} · ${libraryById.get(folderId)?.name ?? 'unfiled'}`, 'success');
        exitSelect();
      }
      setMoving(null);
    } catch (e) {
      showMessage(folderErrorWord(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (going: LibraryItem[]) => {
    if (deleting.current || !going.length) return;
    deleting.current = true;
    setDeleteIncomplete(false);
    setBusy(true);
    setProcessed(0);
    const removed = new Set<string>();
    const mediaIds = going.flatMap((i) => (i.media && i.ref?.id ? [i.ref.id] : []));
    try {
      if (mediaIds.length) {
        const res = await deleteMedia.mutateAsync(mediaIds);
        for (const id of res.deleted) removed.add(refKey({ source: 'media', id }));
      }
      let done = mediaIds.length;
      for (const item of going) {
        const ref = refOf(item);
        if (!ref || item.media) continue;
        try {
          await deleteFile.mutateAsync(ref.id);
          removed.add(refKey(ref));
        } catch {
          // Keep this row for an explicit retry. Continue the rest of the batch.
        }
        setProcessed(++done);
      }
    } finally {
      const remaining = going.filter((item) => {
        const ref = refOf(item);
        return !ref || !removed.has(refKey(ref));
      });
      setDeletingItems(remaining.length ? remaining : null);
      setDeleteIncomplete(remaining.length > 0);
      if (remaining.length) emit(remaining.flatMap((item) => refOf(item) ?? []));
      else exitSelect();
      deleting.current = false;
      setBusy(false);
      setProcessed(0);
      refreshFiles();
      void qc.invalidateQueries({ queryKey: mediaKeys.all });
      showMessage(
        remaining.length
          ? `deleted ${removed.size} · ${remaining.length} kept`
          : `deleted ${removed.size}`,
        remaining.length ? 'error' : 'success',
      );
    }
  };

  const makePublic = async () => {
    const going = publishable.flatMap((i) => (i.ref?.id ? [i.ref.id] : []));
    if (!going.length) return;
    let done = 0;
    let failed = 0;
    setPublishing({ done: 0, total: going.length });
    for (const fileId of going) {
      try {
        const res = await copyLibraryFileToMedia(fileId);
        if (!res.media?.id) throw new Error('not copied');
        done += 1;
      } catch {
        failed += 1;
      }
      setPublishing({ done: done + failed, total: going.length });
    }
    await invalidateLibrary(qc);
    setPublishing(null);
    exitSelect();
    showMessage(
      failed ? `public ${done} · failed ${failed}` : `public ${done}`,
      failed ? 'error' : 'success',
    );
  };

  const download = async () => {
    const media = selectedItems.flatMap((i) => (i.media ? [i.media] : []));
    for (const i of selectedItems) {
      const url = i.file?.downloadUrl || i.file?.url;
      if (!i.media && url) saveFile(url);
    }
    if (media.length) await downloadMediaOriginals(media);
  };

  const renameFolder = (id: number, name: string) =>
    mutations.renameFolder.mutateAsync({ id, name });
  const [deletingFolder, setDeletingFolder] = useState<FolderNode | null>(null);
  // The toolbar's «folder · rename» opens the name field in the headline; leaving the folder closes it.
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setRenaming(false), [loc]);
  const deleteFolder = async (id: number) => {
    const parent = libraryById.get(id)?.parentId ?? 0;
    setBusy(true);
    try {
      await mutations.deleteFolder.mutateAsync({ id });
      if (loc === id) go(parent > 0 ? parent : 'all');
      showMessage('folder deleted', 'success');
      setDeletingFolder(null);
    } catch (e) {
      showMessage(folderErrorWord(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  // ---- drag tiles and folders onto a folder or a crumb ----
  // Narrow windows too (owner 05.12): the targets float at the bottom. On a touch screen a long
  // press selects (selection), so the tiles are not draggable there.
  const canDrag = page && mayWrite && !(phone && coarsePointer);
  const parentOf = useCallback((id: number) => libraryById.get(id)?.parentId, [libraryById]);
  /** Rows by one move, folders one by one; answers how many things moved. */
  const movePayload = async (payload: DragPayload, target: number) => {
    const plan = planDrop(payload, target, parentOf);
    if (plan.refs.length)
      await mutations.moveItems.mutateAsync({ refs: plan.refs, folderId: target });
    for (const id of plan.folderIds) {
      await mutations.moveFolder.mutateAsync({ id, newParentId: target });
    }
    return plan.refs.length + plan.folderIds.length;
  };
  const startDrag = (e: DragEvent, grab: DragGrab) => {
    e.stopPropagation();
    const payload = dragPayload(grab, selected, selectedFolders);
    draggingRef.current = payload;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(LIBRARY_DRAG_TYPE, encodePayload(payload));
    // Safari starts a drag only with some data set; the custom type alone is enough elsewhere.
    e.dataTransfer.setData('text/plain', '');
    // Set the state after the browser took the drag image; a re-render inside dragstart can
    // cancel the drag in WebKit.
    window.setTimeout(() => {
      if (draggingRef.current === payload) setDragging(payload);
    }, 0);
  };
  /** The drop on `target` (0 = top, out of every folder) is allowed: never into itself. */
  const accepts = (target: number) =>
    !!draggingRef.current && canDropOn(draggingRef.current, target, parentOf);
  const dropInto = async (target: number) => {
    const payload = draggingRef.current;
    endDrag();
    if (!payload || !canDropOn(payload, target, parentOf)) return;
    try {
      const n = await movePayload(payload, target);
      if (!n) return;
      showMessage(
        `moved ${n} · ${target ? libraryById.get(target)?.name ?? 'folder' : 'library'}`,
        'success',
      );
      if (payload.refs === selected && payload.folderIds === selectedFolders) exitSelect();
    } catch (e) {
      showMessage(folderErrorWord(e), 'error');
    }
  };

  // ---- item menu: colour/topic deltas, download, delete ----
  const topicList = useFileTopics(false, page).data?.topics;
  const topics = useMemo<LabelTopic[]>(
    () =>
      (topicList ?? []).flatMap((t) =>
        (t.id ?? 0) !== 0
          ? [{ id: t.id ?? 0, name: t.name ?? '', filesCount: t.filesCount ?? 0 }]
          : [],
      ),
    [topicList],
  );
  const topicNames = useMemo(() => new Map(topics.map((t) => [t.id, t.name])), [topics]);
  const assignedFolderTopics = (node: FolderNode) =>
    node.topicIds.flatMap((id) => {
      const topic = topics.find((candidate) => candidate.id === id);
      return topic ? [topic] : [];
    });
  const assignedItemTopics = (item: LibraryItem): LabelTopic[] =>
    itemTopics(item).flatMap((topic) =>
      (topic.id ?? 0) !== 0
        ? [
            {
              id: topic.id ?? 0,
              name: topic.name ?? '',
              filesCount: topic.filesCount ?? 0,
            },
          ]
        : [],
    );
  // Photo labels need media write; without it a mixed selection labels only its files and folders.
  const mayLabelMedia = canWrite(SECTION.media);
  const writeLabels = (refs: LibraryRef[], folderIds: number[], delta: LibraryLabelDelta) => {
    const request = labelLibraryItemsRequest(
      refs.filter((ref) => ref.source === 'file' || mayLabelMedia),
      folderIds,
      delta,
    );
    if (!hasLabelTargets(request)) return;
    mutations.labelItems.mutate(
      { request, topics: topicList ?? [] },
      { onError: (e) => showMessage(folderErrorWord(e), 'error') },
    );
  };
  const [zipping, setZipping] = useState<number[]>([]);
  const [zipBytes, setZipBytes] = useState<Record<number, number>>({});
  const zipFolder = async (id: number) => {
    setZipping((ids) => [...ids, id]);
    try {
      const res = await createLibraryFolderZipLink(id);
      if (!res.url) throw new Error('no link');
      const total = Number(res.totalBytes ?? 0);
      if (total > 0) setZipBytes((m) => ({ ...m, [id]: total }));
      downloadLink(res.url);
    } catch (e) {
      const code = libraryErrorCode(e);
      showMessage(code ? LIBRARY_ERROR_WORD[code] : 'not zipped', 'error');
    } finally {
      setZipping((ids) => ids.filter((z) => z !== id));
    }
  };
  const menuFor = (n: FolderNode): ItemMenuActions | undefined => {
    if (!page || !mayWrite || bulk) return undefined;
    const system = isSystemFolder(n);
    return {
      name: n.name,
      color: n.color,
      assignedTopics: assignedFolderTopics(n),
      topics,
      onLabels: (delta) => writeLabels([], [n.id], delta),
      labeling: mutations.labelItems.isPending,
      onDownload: () => void zipFolder(n.id),
      downloadBytes: zipBytes[n.id],
      downloading: zipping.includes(n.id),
      onOpenCard:
        n.systemRole === 'item' && n.techCardId > 0
          ? () => navigate(generatePath(ROUTES.singleTechCard, { id: String(n.techCardId) }))
          : undefined,
      onRename: system ? undefined : (name) => renameFolder(n.id, name),
      onMove: () => setMoving({ folder: n }),
      onShare: () => setSharing(n),
      onDelete: system ? undefined : () => setDeletingFolder(n),
      deleteLabel: 'delete folder',
    };
  };
  const menuForItem = (item: LibraryItem): ItemMenuActions | undefined => {
    const ref = refOf(item);
    if (!page || !mayWrite || bulk || !ref) return undefined;
    if (ref.source === 'media') {
      const media = item.media;
      if (!mayLabelMedia || !media) return undefined;
      return {
        name: item.name || 'photo',
        color: itemColor(item),
        assignedTopics: assignedItemTopics(item),
        topics,
        onLabels: (delta) => writeLabels([ref], [], delta),
        labeling: mutations.labelItems.isPending,
        onDownload: () => void downloadMediaOriginals([media]),
        onDelete: () => setDeletingItems([item]),
        deleteLabel: 'delete photo',
      };
    }
    if (!item.file) return undefined;
    const url = item.file.downloadUrl || item.file.url;
    return {
      name: item.name || 'file',
      color: itemColor(item),
      assignedTopics: assignedItemTopics(item),
      topics,
      onLabels: (delta) => writeLabels([ref], [], delta),
      labeling: mutations.labelItems.isPending,
      onDownload: url ? () => downloadLink(url) : undefined,
      onRename: (fileName) =>
        mutations.renameFile.mutateAsync({
          id: ref.id,
          fileName,
          topicIds: itemTopics(item).flatMap((t) => (t.id ? [t.id] : [])),
        }),
      onDelete: () => setDeletingItems([item]),
      deleteLabel: 'delete file',
    };
  };

  // ---- pieces ----
  const onClear = narrowed ? () => setFilter(clearFilters(state.filter)) : undefined;
  // With a client-side narrowing (labels: printable only) the server total counts rows that are
  // not listed. Count what is shown, and only once every page is in; until then, no count.
  const shown = listItemFilter ? (hasNextPage ? undefined : items.length) : list.total;
  const countLabel =
    shown === undefined || list.isLoading ? '' : `${shown} ${shown === 1 ? 'item' : 'items'}`;
  const pending = uploader.pending;
  const selCount = selected.length + selectedFolders.length;
  const bulk = page && selCount > 0;
  // The toolbar's «folder» menu: only inside a real folder the user may edit.
  const openFolder =
    page && mayWrite && !bulk && typeof loc === 'number' ? byId.get(loc) : undefined;
  const folderActions = openFolder
    ? {
        onRename: () => setRenaming(true),
        onMove: () => setMoving({ folder: openFolder }),
        onDelete: () => setDeletingFolder(openFolder),
      }
    : undefined;
  const labelableCount =
    selected.filter((ref) => ref.source === 'file' || mayLabelMedia).length +
    selectedFolders.length;
  const bulkTopics = new Map<number, LabelTopic>();
  for (const item of selectedItems) {
    for (const topic of assignedItemTopics(item)) bulkTopics.set(topic.id, topic);
  }
  for (const id of selectedFolders) {
    const node = byId.get(id);
    if (!node) continue;
    for (const topic of assignedFolderTopics(node)) bulkTopics.set(topic.id, topic);
  }
  const bulkMenuActions: ItemMenuActions = {
    color: '',
    assignedTopics: [...bulkTopics.values()],
    topics,
    onLabels: (delta) => writeLabels(selected, selectedFolders, delta),
    labeling: mutations.labelItems.isPending,
  };
  const gridMin = page ? (phone ? 140 : 184) : phone ? 96 : 118;

  // Folder tiles of the open place. Narrowed (or in a picker), a folder with nothing to show
  // is left out; the counts are the server's, under the same filter.
  const hereFolders =
    loc === 'all' ? tree : typeof loc === 'number' ? byId.get(loc)?.children ?? [] : [];
  // Narrowed, a folder shows when it holds a match or matches itself (its name or topics).
  // Shared: every shared folder in the scope, however deep — a filter lists the whole scope.
  // The other filters still apply to it as they do without shared: a match or a match inside.
  const otherNarrowed =
    activeCount({ ...state.filter, shared: false }) > 0 ||
    !!state.filter.search.trim() ||
    folderFilterOn(state.filter);
  const passesOthers = (id: number) => {
    if (!otherNarrowed) return true;
    const node = byId.get(id);
    return !!node && (node.matches || deepCount(node) > 0);
  };
  const sharedFolders = sharedOn
    ? flattenTree(libraryTree).filter(
        (n) =>
          !!sharedIds?.folders.has(n.id) &&
          (loc === 'all' ||
            (typeof loc === 'number' &&
              n.id !== loc &&
              folderPath(libraryById, n.id).some((a) => a.id === loc))) &&
          passesOthers(n.id),
      )
    : undefined;
  const shownFolders = sharedFolders
    ? sharedFolders
    : narrowed
      ? hereFolders.filter((n) => n.matches || deepCount(n) > 0)
      : page
        ? hereFolders
        : hereFolders.filter((n) => deepCount(n) > 0);
  const folderVisible = (node: FolderNode) =>
    narrowed ? node.matches || deepCount(node) > 0 : page || deepCount(node) > 0;

  const displaySelectionEntries = useMemo(
    () => [
      ...shownFolders.map((folder) => ({
        key: folderSelectionKey(folder.id),
        folderId: folder.id,
      })),
      ...items.flatMap((item) => {
        const ref = refOf(item);
        return ref ? [{ key: itemSelectionKey(ref), ref }] : [];
      }),
    ],
    [items, shownFolders],
  );
  const displaySelectionOrder = useMemo(
    () => displaySelectionEntries.map((entry) => entry.key),
    [displaySelectionEntries],
  );
  const refBySelectionKey = useMemo(() => {
    const map = new Map(selected.map((ref) => [itemSelectionKey(ref), ref]));
    for (const entry of displaySelectionEntries) {
      if ('ref' in entry) map.set(entry.key, entry.ref);
    }
    return map;
  }, [displaySelectionEntries, selected]);
  const unifiedSelection = useMemo(
    () => new Set([...selected.map(itemSelectionKey), ...selectedFolders.map(folderSelectionKey)]),
    [selected, selectedFolders],
  );
  const applySelectionKeys = useCallback(
    (keys: ReadonlySet<string>) => {
      const refs: LibraryRef[] = [];
      const folderIds: number[] = [];
      for (const key of keys) {
        if (key.startsWith(FOLDER_SELECTION_PREFIX)) {
          const id = Number(key.slice(FOLDER_SELECTION_PREFIX.length));
          if (Number.isInteger(id) && id > 0) folderIds.push(id);
          continue;
        }
        const ref = refBySelectionKey.get(key);
        if (ref) refs.push(ref);
      }
      setSelectedFolders(folderIds);
      emit(refs);
    },
    [emit, refBySelectionKey],
  );

  const clickModifiers = useRef({ additive: false, shift: false });
  const suppressClick = useRef(false);
  const suppressNextClick = useCallback(() => {
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }, []);
  const selectOrOpen = useCallback(
    (key: string, open: () => void) => {
      const { additive, shift } = clickModifiers.current;
      if (shift) {
        applySelectionKeys(
          rangeSelection(
            displaySelectionOrder,
            selectionAnchor.current,
            key,
            unifiedSelection,
            additive,
          ),
        );
        if (!selectionAnchor.current) selectionAnchor.current = key;
        return;
      }
      if (additive || bulk) {
        selectionAnchor.current = key;
        applySelectionKeys(toggleSelection(unifiedSelection, key));
        return;
      }
      open();
    },
    [applySelectionKeys, bulk, displaySelectionOrder, unifiedSelection],
  );
  const handleItemClick = (item: LibraryItem, key: string) => {
    if (!page) {
      toggle(item);
      return;
    }
    selectOrOpen(key, () => {
      if (onOpen) onOpen(item);
      else toggle(item);
    });
  };

  useEffect(() => {
    if (!bulk) return;
    const clearOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      exitSelect();
    };
    window.addEventListener('keydown', clearOnEscape);
    return () => window.removeEventListener('keydown', clearOnEscape);
  }, [bulk, exitSelect]);

  const [marqueeRect, setMarqueeRect] = useState<SelectionRect | null>(null);
  const marqueeDrag = useRef<MarqueeDrag | null>(null);
  const updateMarqueeRef = useRef<() => void>(() => undefined);
  const updateMarquee = useCallback(() => {
    const drag = marqueeDrag.current;
    const surface = selectionSurfaceRef.current;
    if (!drag?.active || !surface) return;
    const surfaceBox = surface.getBoundingClientRect();
    const current = { x: drag.current.x - surfaceBox.left, y: drag.current.y - surfaceBox.top };
    const visual = selectionRect(drag.origin, current);
    const originInViewport = {
      x: surfaceBox.left + drag.origin.x,
      y: surfaceBox.top + drag.origin.y,
    };
    const marqueeInViewport = selectionRect(originInViewport, drag.current);
    const targets = Array.from(
      surface.querySelectorAll<HTMLElement>('[data-selection-key]'),
      (element) => ({
        key: element.dataset.selectionKey ?? '',
        rect: domRect(element.getBoundingClientRect()),
      }),
    ).filter((target) => target.key);
    applySelectionKeys(
      marqueeSelection(targets, marqueeInViewport, drag.additive ? drag.base : undefined),
    );
    setMarqueeRect(visual);
  }, [applySelectionKeys]);
  updateMarqueeRef.current = updateMarquee;
  const updateMarqueeAfterScroll = useCallback(() => updateMarqueeRef.current(), []);
  useDragAutoScroll(!!marqueeRect, scroller, 'pointer', marqueePointerY, updateMarqueeAfterScroll);

  const longPress = useRef<LongPressState>({ phase: 'idle' });
  const longPressTimer = useRef<number | null>(null);
  const longPressVisited = useRef(new Set<string>());
  const [touchSelecting, setTouchSelecting] = useState(false);
  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  }, []);
  useEffect(() => {
    // The second finger can land outside the library, including on the modal header.
    const cancelMultiTouch = (event: globalThis.PointerEvent) => {
      const press = longPress.current;
      if (
        event.pointerType !== 'touch' ||
        press.phase === 'idle' ||
        press.pointerId === event.pointerId
      )
        return;
      clearLongPressTimer();
      longPress.current = { phase: 'idle' };
      if (press.phase === 'active') {
        longPressVisited.current.clear();
        setTouchSelecting(false);
      }
    };
    window.addEventListener('pointerdown', cancelMultiTouch, true);
    return () => {
      window.removeEventListener('pointerdown', cancelMultiTouch, true);
      clearLongPressTimer();
    };
  }, [clearLongPressTimer]);
  // iOS ignores a touch-action change mid-gesture: block the scroll while the slide selects.
  useEffect(() => {
    const surface = selectionSurfaceRef.current;
    if (!surface) return;
    const block = (e: TouchEvent) => {
      if (longPress.current.phase === 'active') e.preventDefault();
    };
    surface.addEventListener('touchmove', block, { passive: false });
    return () => surface.removeEventListener('touchmove', block);
  }, []);

  // While the marquee is drawn the browser must not paint its own text selection over labels and
  // previews; outside a marquee ordinary text selection stays as it was.
  const suspendTextSelection = (on: boolean) => {
    const root = document.documentElement.style;
    root.userSelect = on ? 'none' : '';
    root.webkitUserSelect = on ? 'none' : '';
    if (on) window.getSelection()?.removeAllRanges();
  };
  useEffect(
    () => () => {
      document.documentElement.style.userSelect = '';
      document.documentElement.style.webkitUserSelect = '';
    },
    [],
  );

  const onSelectionPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || !event.isPrimary || event.button !== 0 || (page && bulk))
      return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-selection-ignore]')) return;
    const key = target.closest<HTMLElement>('[data-selection-key]')?.dataset.selectionKey;
    const offset = target.closest<HTMLElement>('[data-offset]')?.dataset.offset;
    const item = !page && offset !== undefined ? items[Number(offset)] : undefined;
    if (page ? !key : !item || !canPreview(item)) return;
    clearLongPressTimer();
    longPress.current = longPressTransition(
      { phase: 'idle' },
      { type: 'start', pointerId: event.pointerId, point: pointerPoint(event) },
    );
    const pointerId = event.pointerId;
    longPressTimer.current = window.setTimeout(() => {
      const next = longPressTransition(longPress.current, {
        type: 'fire',
        pointerId,
      });
      longPress.current = next;
      if (next.phase !== 'active') return;
      if (item) {
        longPress.current = { phase: 'idle' };
        pressFired.current = true;
        preview(item);
        return;
      }
      if (!key) return;
      selectionAnchor.current = key;
      longPressVisited.current = new Set([key]);
      applySelectionKeys(longPressVisited.current);
      setTouchSelecting(true);
      try {
        selectionSurfaceRef.current?.setPointerCapture(pointerId);
      } catch {
        /* The native gesture won just before the timer fired. */
      }
    }, LONG_PRESS_MS);
  };

  const onSelectionPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!page || event.pointerType === 'touch' || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (
      target.closest('[data-selection-key]') ||
      target.closest('[data-selection-ignore], button, input, textarea, select')
    )
      return;
    const surface = selectionSurfaceRef.current;
    if (!surface) return;
    const box = surface.getBoundingClientRect();
    const origin = { x: event.clientX - box.left, y: event.clientY - box.top };
    marqueePointerY.current = event.clientY;
    marqueeDrag.current = {
      pointerId: event.pointerId,
      origin,
      current: pointerPoint(event),
      base: new Set(unifiedSelection),
      additive: event.metaKey || event.ctrlKey,
      active: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onSelectionPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const press = longPress.current;
    if (press.phase !== 'idle' && press.pointerId === event.pointerId) {
      const next = longPressTransition(press, {
        type: 'move',
        pointerId: event.pointerId,
        point: pointerPoint(event),
      });
      longPress.current = next;
      if (next.phase === 'idle') {
        clearLongPressTimer();
      } else if (next.phase === 'active') {
        event.preventDefault();
        const element = document.elementFromPoint(
          event.clientX,
          event.clientY,
        ) as HTMLElement | null;
        const key = element?.closest<HTMLElement>('[data-selection-key]')?.dataset.selectionKey;
        if (key && !longPressVisited.current.has(key)) {
          longPressVisited.current.add(key);
          applySelectionKeys(longPressVisited.current);
        }
      }
      return;
    }

    const drag = marqueeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.current = pointerPoint(event);
    marqueePointerY.current = event.clientY;
    if (!drag.active) {
      const surface = selectionSurfaceRef.current;
      if (!surface) return;
      const box = surface.getBoundingClientRect();
      const local = { x: event.clientX - box.left, y: event.clientY - box.top };
      if (Math.hypot(local.x - drag.origin.x, local.y - drag.origin.y) <= MARQUEE_START_PX) return;
      drag.active = true;
      suspendTextSelection(true);
    }
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    updateMarquee();
  };

  const finishSelectionPointer = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const press = longPress.current;
    if (press.phase !== 'idle' && press.pointerId === event.pointerId) {
      const wasActive = press.phase === 'active';
      longPress.current = longPressTransition(press, {
        type: cancelled ? 'cancel' : 'end',
        pointerId: event.pointerId,
      });
      clearLongPressTimer();
      longPressVisited.current.clear();
      setTouchSelecting(false);
      if (wasActive) suppressNextClick();
    }
    const drag = marqueeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.active) suppressNextClick();
    suspendTextSelection(false);
    marqueeDrag.current = null;
    marqueePointerY.current = -1;
    setMarqueeRect(null);
  };

  const onSelectionClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    clickModifiers.current = {
      additive: event.metaKey || event.ctrlKey,
      shift: event.shiftKey,
    };
  };

  const onSelectionClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!bulk || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (
      target.closest('[data-selection-key]') ||
      target.closest('[data-selection-ignore], button, input, textarea, select')
    )
      return;
    exitSelect();
  };

  const canNewFolder = page && mayWrite && !bulk && !narrowed && loc !== 'unfiled';
  const canNewFolderFromSelection = page && mayWrite && loc !== 'unfiled';
  const [creatingFolder, setCreatingFolder] = useState<'empty' | 'move' | null>(null);
  const startNewFolder = () => setCreatingFolder('empty');
  const startNewFolderFromSelection = () => setCreatingFolder('move');
  /** A tile dropped on «new folder»: it moves in once the folder is named. */
  const [folderFor, setFolderFor] = useState<DragPayload | null>(null);
  const newFolderTile = creatingFolder && createFolder && (
    <NewFolderTile
      key='new-folder'
      onCancel={() => {
        setCreatingFolder(null);
        setFolderFor(null);
      }}
      onSave={async (name) => {
        const mode = creatingFolder;
        const payload = folderFor ?? { refs: selected, folderIds: selectedFolders };
        const folder = await createFolder(name);
        if (!folder?.id) throw new Error('not saved');
        setCreatingFolder(null);
        setFolderFor(null);
        if (mode !== 'move') return;
        try {
          const n = await movePayload(payload, folder.id);
          showMessage(`moved ${n} · ${folder.name ?? name}`, 'success');
          if (!folderFor || (payload.refs === selected && payload.folderIds === selectedFolders))
            exitSelect();
        } catch (e) {
          showMessage(folderErrorWord(e), 'error');
        }
      }}
    />
  );
  const folderProps = (n: FolderNode) => {
    const key = folderSelectionKey(n.id);
    return {
      node: n,
      filter,
      scrollRoot: page ? null : scrollEl,
      onOpen: () => (page ? selectOrOpen(key, () => go(n.id)) : go(n.id)),
      selected: page
        ? selectedFolders.includes(n.id)
        : pickFolders
          ? pickFolders.selected.includes(n.id)
          : undefined,
      selectionKey: page ? key : undefined,
      drop: canDrag
        ? { accepts: () => accepts(n.id), onDrop: () => void dropInto(n.id) }
        : undefined,
      drag: canDrag
        ? { onDragStart: (e: DragEvent) => startDrag(e, { folderId: n.id }), onDragEnd: endDrag }
        : undefined,
      menu: menuFor(n),
      topicNames,
    };
  };
  const folderTiles = shownFolders.map((n) => (
    <FolderTile key={`folder-${n.id}`} {...folderProps(n)} />
  ));
  const here = typeof loc === 'number' ? byId.get(loc) : undefined;
  const foldersFailed = folders.isError || (page && wholeLibraryFolders.isError);
  const failed = list.isError || (sharedOn && sharedQuery.isError);
  const emptyHere =
    !foldersFailed &&
    !folders.isLoading &&
    !failed &&
    (view === 'all' || !!here) &&
    !list.isLoading &&
    list.total === 0 &&
    (view === 'all' || here?.children.length === 0) &&
    !narrowed &&
    !pending.length &&
    !creatingFolder;

  const searchInput = (
    <Input
      type='text'
      value={search}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
      inputMode='search'
      onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape' && search && !e.nativeEvent.isComposing) {
          e.preventDefault();
          setSearch('');
        }
      }}
      placeholder='search'
      aria-label='search'
      className={
        page
          ? 'min-w-0 flex-1 lg:max-w-60 lg:flex-none'
          : `min-w-24 flex-1 sm:max-w-60 ${phone ? 'h-11' : 'h-8 [@media(pointer:coarse)]:h-11'}`
      }
    />
  );
  // Upload state next to the «+»: «2 of 4» while they go, a red
  // «1 failed» (press: clear) once the refused are all that is left. Nothing when idle.
  const { counts } = uploader;
  const uploadStatus = (fit: string) =>
    !canUpload ? null : uploader.busy ? (
      <Button variant='secondary' size='sm' className={`tabular-nums ${fit}`} onClick={openPicker}>
        {counts.done} of {counts.total}
      </Button>
    ) : counts.failed ? (
      <Button
        variant='secondary'
        size='sm'
        className={`border-error text-error ${fit}`}
        onClick={() => uploader.dismiss()}
      >
        clear {counts.failed} failed
      </Button>
    ) : null;

  // Picker: one line, search and the kind switch, the count at the right (the mockup's picker).
  const pickBar = (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      {searchInput}
      <FilterBox
        filter={state.filter}
        onChange={setFilter}
        facets={facets}
        items={items}
        showAccess={showAccess}
        showTags={showTags}
        sort={sort}
        onSort={setSort}
        phone={phone}
      />
      <Text size='micro' variant='label' component='span' className='ml-auto tabular-nums'>
        {countLabel}
      </Text>
      {pickFolders && typeof loc === 'number' && loc > 0 && (
        <Button
          variant='underline'
          size='xs'
          aria-pressed={pickFolders.selected.includes(loc)}
          onClick={() => {
            const on = pickFolders.selected.includes(loc);
            pickFolders.onChange(
              on ? pickFolders.selected.filter((id) => id !== loc) : [...pickFolders.selected, loc],
            );
          }}
        >
          {pickFolders.selected.includes(loc) ? 'detach folder' : 'attach folder'}
        </Button>
      )}
    </div>
  );

  const libraryToolbar = (
    <LibraryToolbar
      phone={false}
      filter={state.filter}
      onChange={setFilter}
      search={search}
      onSearch={setSearch}
      sort={sort}
      onSort={setSort}
      view={view}
      onView={setView}
      facets={facets}
      items={items}
      showTags={showTags}
      showAccess={showAccess}
      onUpload={canUpload ? openPicker : undefined}
      onNewFolder={canNewFolder ? startNewFolder : undefined}
      onNewNote={newNoteHere}
      folder={folderActions}
    >
      {uploadStatus('h-8')}
    </LibraryToolbar>
  );

  const selectionBar = (
    <SelectionBar
      phone={phone}
      count={selCount}
      itemCount={selected.length}
      labelableCount={mayWrite ? labelableCount : 0}
      busy={!!publishing}
      canMove={mayWrite}
      canDelete={mayWrite}
      canNewFolder={canNewFolderFromSelection}
      creatingFolder={!!creatingFolder}
      labeling={mutations.labelItems.isPending}
      menuActions={bulkMenuActions}
      publish={
        mayPublish
          ? {
              label: publishing ? `${publishing.done} / ${publishing.total}` : 'make public',
              disabled: !!publishing || !publishable.length,
              onClick: () => void makePublic(),
            }
          : undefined
      }
      onAll={() => applySelectionKeys(new Set(displaySelectionOrder))}
      onNone={exitSelect}
      onMove={() => setMoving({})}
      onNewFolder={startNewFolderFromSelection}
      onDownload={() => void download()}
      onDelete={() => setDeletingItems(selectedItems)}
      onClose={exitSelect}
    />
  );

  const pendingTiles = pending.map((p) => (
    <UploadTile
      key={p.key}
      upload={p}
      onRetry={canUpload ? () => retryUpload(p.key) : undefined}
      onRemove={() => uploader.dismiss(p.key)}
    />
  ));
  // A tile dragged inside the library: two big targets laid over the top of the grid — a new
  // folder and the last folder made. Nothing enters the grid's flow.
  const moveTargets: ReactElement[] = [];
  if (dragging && canDrag) {
    if (loc !== 'unfiled' && !creatingFolder)
      moveTargets.push(
        <MoveTarget
          key='move-new'
          plus
          label='new folder'
          drop={{
            accepts: () => !!draggingRef.current,
            onDrop: () => {
              const payload = draggingRef.current;
              endDrag();
              if (!payload) return;
              setFolderFor(payload);
              setCreatingFolder('move');
            },
          }}
        />,
      );
    let last: FolderNode | undefined;
    for (const n of byId.values())
      if (n.id !== loc && (!last || n.id > last.id) && canDropOn(dragging, n.id, parentOf))
        last = n;
    if (last) {
      const id = last.id;
      moveTargets.push(
        <MoveTarget
          key='move-last'
          label={last.name || 'folder'}
          drop={{ accepts: () => accepts(id), onDrop: () => void dropInto(id) }}
        />,
      );
    }
  }
  const uploadDoor = !page && canUpload && (
    <AddDoor key='upload-door' shape='tile' className='h-full min-h-32 w-full' onClick={openPicker}>
      upload
    </AddDoor>
  );
  const itemTiles = items.map((item, i) => {
    const ref = refOf(item);
    if (!ref) return null;
    const key = refKey(ref);
    const isSelected = selectedKeys.has(key);
    const menu = menuForItem(item);
    const allPath = view === 'all' ? relativeFolderPath(libraryById, loc, item.folderId) : '';
    const allMeta = [
      String(item.createdAt ?? '').slice(0, 10),
      Number(item.sizeBytes) > 0 ? formatBytes(item.sizeBytes) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <div
        key={key}
        data-offset={i}
        data-selection-key={page ? itemSelectionKey(ref) : undefined}
        className='group relative min-w-0'
        draggable={canDrag || undefined}
        onDragStart={canDrag ? (e) => startDrag(e, { ref }) : undefined}
        onDragEnd={canDrag ? endDrag : undefined}
        onKeyDownCapture={() => {
          pressFired.current = false;
        }}
        onPointerDownCapture={() => {
          pressFired.current = false;
        }}
        onContextMenu={(event) => {
          if (pressFired.current) event.preventDefault();
        }}
      >
        <ItemThumb
          item={item}
          selected={isSelected}
          targetRatios={targetRatios}
          mark={errors?.[key]}
          busy={busySet.has(key)}
          fresh={uploader.fresh.has(key)}
          quietSelect={!page}
          onClick={() => {
            if (pressFired.current) {
              pressFired.current = false;
              return;
            }
            handleItemClick(item, itemSelectionKey(ref));
          }}
          sub={
            view === 'all' ? (
              <span className='block truncate'>
                {!phone && (
                  <span className='group-hover:hidden'>{allMeta || libraryKindWord(item)}</span>
                )}
                <span className={phone ? '' : 'hidden group-hover:inline'}>{allPath}</span>
              </span>
            ) : undefined
          }
        />
        {menu && <ItemMenu actions={menu} triggerClassName='absolute right-2.5 top-2.5 z-[1]' />}
        {!page && (
          <>
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute left-2.5 top-2.5 z-[1] size-4.5 items-center justify-center border border-textColor',
                isSelected
                  ? 'flex bg-textColor text-bgColor'
                  : 'hidden bg-bgColor group-hover:flex',
              )}
            >
              {isSelected && <CheckIcon width={14} height={14} />}
            </span>
            {canPreview(item) && (
              <span className='absolute right-2.5 top-2.5 z-[1] hidden group-hover:flex group-focus-within:flex [@media(hover:none)]:flex [@media(any-pointer:coarse)]:flex'>
                <Button
                  variant='secondary'
                  data-selection-ignore
                  aria-label={`preview ${item.name || libraryKindWord(item)}`}
                  title='preview'
                  className='flex size-8 min-w-8 items-center justify-center border-textColor p-1 [@media(pointer:coarse)]:size-[var(--menu-row,2.75rem)] hover:bg-textColor hover:text-bgColor [&>svg]:block'
                  onClick={() => preview(item)}
                >
                  <EnterFullScreenIcon width={14} height={14} aria-hidden />
                </Button>
              </span>
            )}
          </>
        )}
      </div>
    );
  });
  const nothing = (
    <div className='flex items-center justify-center gap-2 py-10'>
      <Text variant='label'>nothing found</Text>
      {onClear && (
        <Button variant='underline' size='xs' onClick={onClear}>
          clear
        </Button>
      )}
    </div>
  );
  const noRows = items.length === 0 && !pending.length;
  /**
   * The place in one grid: its folder tiles first, in the files' footprint, then the doors, the
   * uploads and the files. The list view puts the folder rows before the file rows.
   */
  const itemsBlock = () => {
    // Loading keeps the shape of the answer: hatched tiles (rows in the list view), no bare line.
    if (list.isLoading || (sharedOn && sharedQuery.isPending))
      return view === 'list' ? (
        <SkeletonBlocks count={8} height={40} />
      ) : (
        <LoadingTiles min={gridMin} />
      );
    if (failed && !items.length) return null;
    // The folder tab stands above the tile: the grid leaves it room on every row.
    const visibleFolderTiles = view === 'grid' ? folderTiles : [];
    const tabRoom = visibleFolderTiles.length ? 'gap-y-4 pt-2.5' : undefined;
    if (view === 'list') {
      const doors = [
        ...newFolderFirst(
          newFolderTile,
          [uploadDoor].filter((item): item is ReactElement => !!item),
        ),
      ];
      return (
        <LibraryListView
          folders={shownFolders}
          items={items}
          phone={phone}
          filter={filter}
          sort={sort}
          itemFilter={itemFilter}
          folderVisible={folderVisible}
          onFolderOpen={(node) => go(node.id)}
          onItemOpen={(item) => (page && onOpen ? onOpen(item) : toggle(item))}
          menuForFolder={menuFor}
          menuForItem={menuForItem}
          before={
            doors.length > 0 || pending.length > 0 ? (
              <>
                {doors.length > 0 && <Tiles min={gridMin}>{doors}</Tiles>}
                {pending.length > 0 && (
                  <div className='flex flex-col bg-bgColor'>
                    {pending.map((upload) => (
                      <UploadRow
                        key={upload.key}
                        upload={upload}
                        onRetry={canUpload ? () => retryUpload(upload.key) : undefined}
                        onRemove={() => uploader.dismiss(upload.key)}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : undefined
          }
        />
      );
    }
    // «upload» is always the first tile, before the folders, whatever the filter or search.
    const lead = [uploadDoor, ...newFolderFirst(newFolderTile, visibleFolderTiles)].filter(
      (item): item is ReactElement => !!item,
    );
    if (noRows && !lead.length) return narrowed ? nothing : null;
    return (
      <div ref={gridRef} className='flex flex-col gap-3'>
        <Tiles min={gridMin} className={tabRoom}>
          {lead}
          {pendingTiles}
          {itemTiles}
        </Tiles>
        {noRows && narrowed && !visibleFolderTiles.length && nothing}
      </div>
    );
  };

  const emptyBlock = (
    <Placeholder className='h-72 w-full'>
      <div
        className={cn(placeholderClass({ part: 'plate' }), 'flex flex-col items-center gap-2.5')}
      >
        <Text size='micro' variant='label' tracking='label' component='span'>
          empty
        </Text>
        {canUpload && (
          <Button variant='secondary' size='sm' onClick={openPicker}>
            + upload
          </Button>
        )}
      </div>
    </Placeholder>
  );

  const groupCount = shown === undefined ? '' : String(shown);
  const body = emptyHere ? (
    emptyBlock
  ) : (
    <div className='flex flex-col'>
      {narrowed && !failed && <GroupLabel flush={!page}>{`${groupCount} found`}</GroupLabel>}
      {itemsBlock()}
    </div>
  );

  const tail = (
    <>
      {failed && (
        <LoadError
          subject='files'
          retry={() => {
            if (list.isError) void list.retry();
            if (sharedOn && sharedQuery.isError) void sharedQuery.refetch();
          }}
        />
      )}
      {hasNextPage && <div ref={setSentinel} aria-hidden className='h-px' />}
      {isFetchingNextPage && <Loader />}
    </>
  );

  const collection = (
    <div
      ref={selectionSurfaceRef}
      className={`relative ${touchSelecting ? 'select-none' : ''}`}
      style={touchSelecting ? { touchAction: 'none' } : undefined}
      onPointerDownCapture={onSelectionPointerDownCapture}
      onPointerDown={onSelectionPointerDown}
      onPointerMove={onSelectionPointerMove}
      onPointerUp={finishSelectionPointer}
      onPointerCancel={(event) => finishSelectionPointer(event, true)}
      onClickCapture={onSelectionClickCapture}
      onClick={onSelectionClick}
      onContextMenu={(event) => {
        if (longPress.current.phase !== 'idle') event.preventDefault();
      }}
    >
      {foldersFailed && (
        <LoadError
          subject='folders'
          retry={() => {
            if (folders.isError) void folders.refetch({ cancelRefetch: false });
            if (page && wholeLibraryFolders.isError)
              void wholeLibraryFolders.refetch({ cancelRefetch: false });
          }}
        />
      )}
      {body}
      {tail}
      {marqueeRect && (
        <div
          aria-hidden
          className='pointer-events-none absolute z-10 border border-textColor/40 bg-textColor/5'
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.right - marqueeRect.left,
            height: marqueeRect.bottom - marqueeRect.top,
          }}
        />
      )}
    </div>
  );

  // Reserve a row for the count, but let long paths and rename errors push the toolbar down.
  const headline = (
    <div
      className={cn(
        'flex min-h-6 min-w-0 items-center gap-1.5 [@media(pointer:coarse)]:min-h-11',
        page && 'min-h-12 border-b border-borderColor py-2',
      )}
    >
      {page && !phone && (
        <Button
          variant='default'
          aria-label={treeCollapsed ? 'show folders' : 'hide folders'}
          title={treeCollapsed ? 'show folders' : 'hide folders'}
          className='flex size-8 shrink-0 items-center justify-center border-0 p-0 [@media(pointer:coarse)]:size-11'
          onClick={() =>
            setTreeCollapsed((before) => {
              writeFolderTreeCollapsed(!before);
              return !before;
            })
          }
        >
          {treeCollapsed ? (
            <ChevronRightIcon className='size-3.5' />
          ) : (
            <ChevronLeftIcon className='size-3.5' />
          )}
        </Button>
      )}
      <div className='min-w-0 flex-1'>
        <Headline
          loc={loc}
          byId={libraryById}
          phone={phone}
          renaming={renaming && !!openFolder}
          onRenamingChange={setRenaming}
          onGo={go}
          compact={!page}
          onRename={renameFolder}
          drop={dragging ? { accepts, onDrop: (target) => void dropInto(target) } : undefined}
          extra={
            page && !bulk && (view === 'all' || headlineTools) ? (
              <>
                {view === 'all' && (
                  <Text size='micro' variant='label' component='span' className='tabular-nums'>
                    {list.total} files
                  </Text>
                )}
                {headlineTools}
              </>
            ) : undefined
          }
        />
      </div>
    </div>
  );

  const phoneStatus = bulk ? null : uploadStatus('order-last min-h-8 w-full basis-full px-2');
  const stickyTools =
    '[@media(pointer:coarse)]:sticky [@media(pointer:coarse)]:top-16 [@media(pointer:coarse)]:z-10 [@media(pointer:coarse)]:bg-pageBg';
  const phoneLayout = (
    <div className={`flex flex-col gap-2.5 ${bulk ? 'pb-20' : ''}`}>
      {(page || loc !== 'all') && headline}
      {page ? (
        <div ref={toolsRef} className={stickyTools}>
          <LibraryToolbar
            phone
            filter={state.filter}
            onChange={setFilter}
            search={search}
            onSearch={setSearch}
            sort={sort}
            onSort={setSort}
            view={view}
            onView={setView}
            facets={facets}
            items={items}
            showTags={showTags}
            showAccess={showAccess}
            onUpload={canUpload ? openPicker : undefined}
            onNewFolder={canNewFolder ? startNewFolder : undefined}
            onNewNote={newNoteHere}
            folder={folderActions}
          >
            {phoneStatus}
          </LibraryToolbar>
        </div>
      ) : (
        pickBar
      )}
      {collection}
      {page && bulk && selectionBar}
    </div>
  );

  const desktopLayout = (
    <div className='flex flex-col gap-2.5'>
      {(page || loc !== 'all') && headline}
      {page ? (
        <div ref={toolsRef} className={`${stickyTools} [@media(pointer:coarse)]:py-1`}>
          {bulk ? selectionBar : libraryToolbar}
        </div>
      ) : (
        pickBar
      )}
      {page ? (
        <div
          className={
            treeCollapsed
              ? 'min-w-0'
              : 'grid min-w-0 grid-cols-[15rem_minmax(0,1fr)] items-start gap-2'
          }
        >
          <div className={treeCollapsed ? 'hidden' : undefined}>
            <FolderTree
              tree={libraryTree}
              byId={libraryById}
              current={loc}
              ready={wholeLibraryFolders.isFetched}
              drop={dragging ? { accepts, onDrop: (target) => void dropInto(target) } : undefined}
              onGo={go}
            />
          </div>
          <div className='min-w-0'>{collection}</div>
        </div>
      ) : (
        collection
      )}
    </div>
  );

  return (
    <div>
      <Input
        ref={pickerRef}
        type='file'
        multiple
        hidden
        className='hidden'
        aria-hidden
        tabIndex={-1}
        accept={accept === 'visual' ? 'image/*,video/*,.svg' : undefined}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          intake(files);
        }}
      />
      {onDiskFolders && (
        <input
          ref={folderPickerRef}
          type='file'
          hidden
          aria-hidden
          tabIndex={-1}
          {...{ webkitdirectory: '', directory: '' }}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            const picked = foldersFromInput(Array.from(e.target.files ?? []));
            e.target.value = '';
            if (picked.length) onDiskFolders(picked);
          }}
        />
      )}
      {phone ? phoneLayout : desktopLayout}
      {quick && <FileQuickView file={quick} onClose={() => setQuick(null)} />}
      {scroller && monthIndex.total > 0 && sort === 'new' && view !== 'list' && (
        <DateScrubber
          scrollEl={scroller}
          months={months}
          labelAt={labelAt}
          offsetToScrollTop={offsetToScrollTop}
          onJump={(year, month) => {
            const off = monthIndex.offsetOf(year, month);
            pendingMonth.current = off !== null && off >= items.length ? off : null;
            if (off !== null) void list.fetchUntil(off);
          }}
          insetTop={insetTop}
          insetBottom={bulk && phone ? 66 : 0}
          floorRef={gridRef}
        />
      )}
      {!page && (
        <MediaViewer
          items={viewerItems}
          index={viewer.index}
          open={viewer.open}
          onOpenChange={viewer.onOpenChange}
          onIndexChange={viewer.onIndexChange}
          onRotate={(dataUrl, item) => item.meta?.id && replacePicture(item.meta.id, dataUrl)}
        />
      )}
      {page && (
        <>
          <MoveDialog
            open={!!moving}
            title={moving?.folder ? `move ${moving.folder.name}` : `move ${selCount}`}
            tree={libraryTree}
            exclude={
              moving?.folder ??
              (selectedFolders.length === 1 ? libraryById.get(selectedFolders[0]) : undefined)
            }
            rootLabel={moving?.folder ? 'top' : 'unfiled'}
            busy={busy}
            onOpenChange={(next) => !next && setMoving(null)}
            onMove={(id) => void moveTo(id)}
          />
          <ConfirmationModal
            open={!!sharing}
            onOpenChange={(next) => !next && setSharing(null)}
            onConfirm={() => setSharing(null)}
            title={sharing ? `share ${sharing.name}` : 'share'}
            hideActions
          >
            {sharing && (
              <FileAccessSection
                folder={{ id: sharing.id, accessLevel: sharing.accessLevel }}
                writable={mayWrite}
                phone={phone}
              />
            )}
          </ConfirmationModal>
          <DeleteDialog
            open={!!deletingItems}
            items={deletingItems ?? []}
            processed={processed}
            busy={busy}
            incomplete={deleteIncomplete}
            onOpenChange={(next) => {
              if (!next) {
                setDeletingItems(null);
                setDeleteIncomplete(false);
              }
            }}
            onDelete={(going) => void remove(going)}
          />
          <DeleteFolderDialog
            folder={deletingFolder}
            busy={busy}
            onOpenChange={(next) => !next && setDeletingFolder(null)}
            onDelete={(f) => void deleteFolder(f.id)}
          />
        </>
      )}
      {moveTargets.length > 0 && (
        <FloatingMoveTargets anchor={selectionSurfaceRef} minTop={targetsMinTop}>
          {moveTargets}
        </FloatingMoveTargets>
      )}
      {/* Held at the top edge: a 2px rail says «hold to jump up». No line while idle. */}
      {dragging && topHot && (
        <span
          aria-hidden
          className='pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 bg-highlightColor'
        />
      )}
    </div>
  );
}
