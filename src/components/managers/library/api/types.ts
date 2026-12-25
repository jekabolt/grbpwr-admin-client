import type {
  FileTopic,
  LibraryFileType,
  LibraryFolder,
  LibraryItem,
  LibraryItemFilter,
  LibraryItemRef,
  LibraryKind,
  LabelLibraryItemsRequest,
  LibrarySort,
  LibrarySource,
} from 'api/proto-http/admin';

export type { LibraryFolder, LibraryItem, LibraryKind };

/** Which table a row lives in. Media id 7 and file id 7 are two different rows. */
export type LibrarySourceKey = 'media' | 'file';

/** The row key of the unified library on the client. */
export type LibraryRef = { source: LibrarySourceKey; id: number };

/** One labels write. Missing fields are unchanged; `setColor` is the explicit colour delta. */
export type LibraryLabelDelta = {
  setColor?: boolean;
  color?: string;
  addTopicIds?: number[];
  newTopics?: string[];
  removeTopicIds?: number[];
};

export function colorLabelDelta(color: string): LibraryLabelDelta {
  return { setColor: true, color };
}

export function addTopicLabelDelta(id: number): LibraryLabelDelta {
  return { addTopicIds: [id] };
}

export function newTopicLabelDelta(name: string): LibraryLabelDelta {
  return { newTopics: [name.trim()] };
}

export function removeTopicLabelDelta(id: number): LibraryLabelDelta {
  return { removeTopicIds: [id] };
}

/** Turns the browser's mixed selection (files, photos, folders) into the label RPC payload. */
export function labelLibraryItemsRequest(
  refs: LibraryRef[],
  folderIds: number[],
  delta: LibraryLabelDelta,
): LabelLibraryItemsRequest {
  const fileIds = [...new Set(refs.filter((r) => r.source === 'file').map((r) => r.id))].filter(
    (id) => id > 0,
  );
  const mediaIds = [...new Set(refs.filter((r) => r.source === 'media').map((r) => r.id))].filter(
    (id) => id > 0,
  );
  const folders = [...new Set(folderIds)].filter((id) => id > 0);
  return {
    fileIds: fileIds.length ? fileIds : undefined,
    mediaIds: mediaIds.length ? mediaIds : undefined,
    folderIds: folders.length ? folders : undefined,
    setColor: delta.setColor || undefined,
    color: delta.setColor ? delta.color ?? '' : undefined,
    addTopicIds: delta.addTopicIds?.length ? delta.addTopicIds : undefined,
    newTopics: delta.newTopics?.map((name) => name.trim()).filter(Boolean),
    removeTopicIds: delta.removeTopicIds?.length ? delta.removeTopicIds : undefined,
  };
}

export function hasLabelTargets(request: LabelLibraryItemsRequest): boolean {
  return !!request.fileIds?.length || !!request.mediaIds?.length || !!request.folderIds?.length;
}

/** The colour mark of a row: a file keeps it on its file, a photo on the item itself. */
export function itemColor(item: LibraryItem): string {
  return (item.file ? item.file.color : item.color) ?? '';
}

/** The topics of a row: a file keeps them on its file, a photo on the item itself. */
export function itemTopics(item: LibraryItem): FileTopic[] {
  return (item.file ? item.file.topics : item.topics) ?? [];
}

/** String form of a ref, for maps, sets and React keys: `m:12` | `f:7`. */
export type RefKey = `m:${number}` | `f:${number}`;

export function refKey(ref: LibraryRef): RefKey {
  return ref.source === 'media' ? `m:${ref.id}` : `f:${ref.id}`;
}

export function parseRefKey(key: string): LibraryRef | undefined {
  const m = /^([mf]):(\d+)$/.exec(key);
  if (!m) return undefined;
  const id = Number(m[2]);
  if (!id) return undefined;
  return { source: m[1] === 'm' ? 'media' : 'file', id };
}

export function sameRef(a: LibraryRef, b: LibraryRef): boolean {
  return a.source === b.source && a.id === b.id;
}

export function sourceToPb(source: LibrarySourceKey): LibrarySource {
  return source === 'media' ? 'LIBRARY_SOURCE_MEDIA' : 'LIBRARY_SOURCE_FILE';
}

export function sourceFromPb(source: LibrarySource | undefined): LibrarySourceKey | undefined {
  if (source === 'LIBRARY_SOURCE_MEDIA') return 'media';
  if (source === 'LIBRARY_SOURCE_FILE') return 'file';
  return undefined;
}

export function refToPb(ref: LibraryRef): LibraryItemRef {
  return { source: sourceToPb(ref.source), id: ref.id };
}

export function refFromPb(ref: LibraryItemRef | undefined): LibraryRef | undefined {
  const source = sourceFromPb(ref?.source);
  const id = ref?.id ?? 0;
  if (!source || !id) return undefined;
  return { source, id };
}

/** The ref of a list row; undefined for a malformed row (no source or id). */
export function refOf(item: LibraryItem): LibraryRef | undefined {
  return refFromPb(item.ref);
}

/** The kind chips of the toolbar. Vector and 3D sit inside pictures as a refinement. */
export type KindGroup = 'pictures' | 'video' | 'documents';

export const KIND_GROUPS: Record<KindGroup, LibraryKind[]> = {
  pictures: ['LIBRARY_KIND_IMAGE', 'LIBRARY_KIND_VECTOR', 'LIBRARY_KIND_MODEL'],
  video: ['LIBRARY_KIND_VIDEO'],
  documents: ['LIBRARY_KIND_DOCUMENT'],
};

export const ALL_KINDS: LibraryKind[] = [
  'LIBRARY_KIND_IMAGE',
  'LIBRARY_KIND_VIDEO',
  'LIBRARY_KIND_VECTOR',
  'LIBRARY_KIND_MODEL',
  'LIBRARY_KIND_DOCUMENT',
];

/** The short word for a kind (tile caption of a nameless media row). */
export const KIND_WORD: Record<LibraryKind, string> = {
  LIBRARY_KIND_UNSPECIFIED: 'file',
  LIBRARY_KIND_IMAGE: 'image',
  LIBRARY_KIND_VIDEO: 'video',
  LIBRARY_KIND_VECTOR: 'vector',
  LIBRARY_KIND_MODEL: '3d',
  LIBRARY_KIND_DOCUMENT: 'document',
};

/** The file-type axis of the filter (proto `LibraryFileType`): the filter window's «kind». */
export type LibraryFileTypeKey =
  | 'image'
  | 'video'
  | 'pdf'
  | 'note'
  | 'table'
  | 'archive'
  | 'dxf'
  | 'other';

/** The window's order of the kinds. */
export const FILE_TYPES: LibraryFileTypeKey[] = [
  'image',
  'video',
  'pdf',
  'note',
  'table',
  'archive',
  'dxf',
  'other',
];

const FILE_TYPE_TO_PB: Record<LibraryFileTypeKey, LibraryFileType> = {
  image: 'LIBRARY_FILE_TYPE_IMAGE',
  video: 'LIBRARY_FILE_TYPE_VIDEO',
  pdf: 'LIBRARY_FILE_TYPE_PDF',
  note: 'LIBRARY_FILE_TYPE_NOTE',
  table: 'LIBRARY_FILE_TYPE_TABLE',
  archive: 'LIBRARY_FILE_TYPE_ARCHIVE',
  dxf: 'LIBRARY_FILE_TYPE_DXF',
  other: 'LIBRARY_FILE_TYPE_OTHER',
};

/** The filter window's word for a kind: a .rul grade file travels with its dxf. */
export function fileTypeLabel(t: LibraryFileTypeKey): string {
  return t === 'dxf' ? 'dxf + rul' : t;
}

export function fileTypeToPb(t: LibraryFileTypeKey): LibraryFileType {
  return FILE_TYPE_TO_PB[t];
}

/** The key of a wire type; undefined for UNSPECIFIED or a value this client does not know. */
export function fileTypeFromPb(t: LibraryFileType | undefined): LibraryFileTypeKey | undefined {
  return FILE_TYPES.find((k) => FILE_TYPE_TO_PB[k] === t);
}

export function isFileTypeKey(v: string): v is LibraryFileTypeKey {
  return (FILE_TYPES as string[]).includes(v);
}

export type LibraryAcceptKey = 'visual' | 'any';
export type LibraryUsageKey = 'used' | 'free';
/** `private` = files without a public twin; `public` = media rows. */
export type LibraryAccessKey = 'private' | 'public';
export type LibrarySortKey = 'new' | 'old' | 'name' | 'size' | 'color';

export const DEFAULT_SORT: LibrarySortKey = 'new';

/**
 * The client shape of the server filter (proto `LibraryItemFilter`).
 *
 * - `0` / `''` / `[]` mean "not set", as on the wire.
 * - `createdFrom` / `createdTo` are calendar days `YYYY-MM-DD` (UTC), both INCLUSIVE.
 *   `toPbFilter` turns `createdTo` into the next day's midnight, because the server range is
 *   `[from, to)`.
 * - `ratios`: server keys such as `4:5`, or `other`.
 */
export type LibraryFilter = {
  kinds: LibraryKind[];
  /** File types (the toolbar's kind). The library toolbar sends these, not `kinds`. */
  types: LibraryFileTypeKey[];
  accept: LibraryAcceptKey;
  sources: LibrarySourceKey[];
  originals?: boolean;
  folderId: number;
  noFolder: boolean;
  includeSubfolders: boolean;
  search: string;
  projectTopicId: number;
  topicIds: number[];
  uploadedById: number;
  createdFrom: string;
  createdTo: string;
  usage: LibraryUsageKey | undefined;
  access: LibraryAccessKey | undefined;
  ratios: string[];
  /** Client-only: just the shared files and folders (the shared list's ids); not on the wire. */
  shared: boolean;
};

export const EMPTY_FILTER: LibraryFilter = {
  kinds: [],
  types: [],
  accept: 'any',
  sources: [],
  folderId: 0,
  noFolder: false,
  includeSubfolders: false,
  search: '',
  projectTopicId: 0,
  topicIds: [],
  uploadedById: 0,
  createdFrom: '',
  createdTo: '',
  usage: undefined,
  access: undefined,
  ratios: [],
  shared: false,
};

export function makeFilter(partial?: Partial<LibraryFilter>): LibraryFilter {
  return { ...EMPTY_FILTER, ...(partial ?? {}) };
}

const SORT_TO_PB: Record<LibrarySortKey, LibrarySort> = {
  new: 'LIBRARY_SORT_NEW',
  old: 'LIBRARY_SORT_OLD',
  name: 'LIBRARY_SORT_NAME',
  size: 'LIBRARY_SORT_SIZE',
  color: 'LIBRARY_SORT_COLOR',
};

export function toPbSort(sort: LibrarySortKey): LibrarySort {
  return SORT_TO_PB[sort];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` → RFC 3339 midnight UTC; `''` for anything else. */
function dayStart(day: string): string {
  if (!DAY_RE.test(day)) return '';
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}

/** The midnight after `day`: the exclusive end of an inclusive last day. */
function dayAfter(day: string): string {
  const start = dayStart(day);
  if (!start) return '';
  return new Date(Date.parse(start) + 24 * 60 * 60 * 1000).toISOString();
}

export function toPbFilter(f: LibraryFilter): LibraryItemFilter {
  const from = dayStart(f.createdFrom);
  const to = dayAfter(f.createdTo);
  return {
    kinds: f.kinds.length ? f.kinds : undefined,
    accept: f.accept === 'visual' ? 'LIBRARY_ACCEPT_VISUAL' : 'LIBRARY_ACCEPT_ANY',
    sources:
      f.originals && (!f.sources.length || f.sources.includes('file'))
        ? ['LIBRARY_SOURCE_FILE']
        : f.sources.length
          ? f.sources.map(sourceToPb)
          : undefined,
    folderId: f.noFolder ? undefined : f.folderId || undefined,
    noFolder: f.noFolder || undefined,
    includeSubfolders: (!f.noFolder && f.folderId > 0 && f.includeSubfolders) || undefined,
    search: f.search.trim() || undefined,
    projectTopicId: f.projectTopicId || undefined,
    topicIds: f.topicIds.length ? f.topicIds : undefined,
    uploadedById: f.uploadedById || undefined,
    createdFrom: from || undefined,
    createdTo: to || undefined,
    usage:
      f.usage === 'used'
        ? 'LIBRARY_USAGE_USED'
        : f.usage === 'free'
          ? 'LIBRARY_USAGE_FREE'
          : undefined,
    access:
      f.access === 'private'
        ? 'LIBRARY_ACCESS_PRIVATE'
        : f.access === 'public'
          ? 'LIBRARY_ACCESS_PUBLIC'
          : undefined,
    ratios: f.ratios.length ? f.ratios : undefined,
    types: f.types.length ? f.types.map(fileTypeToPb) : undefined,
  };
}

/**
 * A canonical, order-free copy of the filter: the query-key part. Two filters that ask the
 * server the same question give equal keys.
 */
export function canonicalFilter(f: LibraryFilter): LibraryFilter {
  const num = (a: number[]) => [...new Set(a)].sort((x, y) => x - y);
  const str = <T extends string>(a: T[]) => [...new Set(a)].sort() as T[];
  return {
    kinds: str(f.kinds),
    types: str(f.types),
    accept: f.accept,
    sources: str(f.sources),
    originals: f.originals || undefined,
    folderId: f.noFolder ? 0 : f.folderId,
    noFolder: f.noFolder,
    includeSubfolders: !f.noFolder && f.folderId > 0 && f.includeSubfolders,
    search: f.search.trim(),
    projectTopicId: f.projectTopicId,
    topicIds: num(f.topicIds),
    uploadedById: f.uploadedById,
    createdFrom: f.createdFrom,
    createdTo: f.createdTo,
    usage: f.usage,
    access: f.access,
    ratios: str(f.ratios),
    // Not sent to the server, so not part of the question either.
    shared: false,
  };
}

/** The same filter with the folder fields cleared (folders and facets of the rail ignore them). */
export function withoutFolder(f: LibraryFilter): LibraryFilter {
  return { ...f, folderId: 0, noFolder: false, includeSubfolders: false };
}
