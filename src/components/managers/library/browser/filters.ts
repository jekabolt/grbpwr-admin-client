import {
  KIND_GROUPS,
  type KindGroup,
  type LibraryFilter,
  type LibraryKind,
  makeFilter,
} from '../api/types';

/** The rail's period rows. Each is a `createdFrom` day with an open end. */
export type PeriodKey = '7d' | '30d' | 'year';

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'year', label: 'this year' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** First day (UTC, inclusive) of a period ending today. */
export function periodFrom(key: PeriodKey, now: Date = new Date()): string {
  if (key === 'year') return `${now.getUTCFullYear()}-01-01`;
  const back = key === '7d' ? 6 : 29;
  return isoDay(new Date(now.getTime() - back * DAY_MS));
}

/** The preset a filter's dates match, if any (a hand-made range from the URL matches none). */
export function periodOf(f: LibraryFilter, now: Date = new Date()): PeriodKey | undefined {
  if (!f.createdFrom || f.createdTo) return undefined;
  return PERIODS.find((p) => periodFrom(p.key, now) === f.createdFrom)?.key;
}

export const GROUP_ORDER: KindGroup[] = ['pictures', 'video', 'documents'];

/** The kind groups a host's narrowing leaves on screen. */
export function visibleGroups(allowed: LibraryKind[] | undefined): KindGroup[] {
  if (!allowed?.length) return GROUP_ORDER;
  return GROUP_ORDER.filter((g) => KIND_GROUPS[g].some((k) => allowed.includes(k)));
}

export function groupOn(kinds: LibraryKind[], g: KindGroup): boolean {
  return KIND_GROUPS[g].every((k) => kinds.includes(k));
}

export function toggleGroup(kinds: LibraryKind[], g: KindGroup): LibraryKind[] {
  const group = KIND_GROUPS[g];
  if (groupOn(kinds, g)) return kinds.filter((k) => !group.includes(k));
  return [...new Set([...kinds, ...group])];
}

/** How many filter groups narrow the list (search and folder not counted). */
export function activeCount(f: LibraryFilter): number {
  return [
    f.kinds.length > 0,
    f.types.length > 0,
    !!f.usage,
    !!f.access || !!f.originals,
    f.uploadedById > 0,
    !!(f.createdFrom || f.createdTo),
    f.projectTopicId > 0,
    f.topicIds.length > 0,
    f.ratios.length > 0,
    f.shared,
  ].filter(Boolean).length;
}

/**
 * The filter box's number: how many of the window's groups are set — kind (with its ratio),
 * uploaded by, period, usage, access, shared. Tags, search and folders are not counted.
 */
export function windowCount(f: LibraryFilter): number {
  return [
    f.types.length > 0 || f.kinds.length > 0 || f.ratios.length > 0,
    f.uploadedById > 0,
    !!(f.createdFrom || f.createdTo),
    !!f.usage,
    !!f.access || !!f.originals,
    f.shared,
  ].filter(Boolean).length;
}

/** The window's groups off (kind, ratio, uploaded by, period, usage, access, shared). */
export function clearWindow(f: LibraryFilter): LibraryFilter {
  return {
    ...f,
    kinds: [],
    types: [],
    ratios: [],
    uploadedById: 0,
    createdFrom: '',
    createdTo: '',
    usage: undefined,
    access: undefined,
    originals: undefined,
    shared: false,
  };
}

/** The folder filter is on: one folder and everything under it, listed flat. */
export function folderFilterOn(f: LibraryFilter): boolean {
  return !f.noFolder && f.folderId > 0 && f.includeSubfolders;
}

/**
 * Every filter group and the search off; the open folder and the host's fields stay. The
 * folder filter is a filter too: it goes back to the top.
 */
export function clearFilters(f: LibraryFilter): LibraryFilter {
  const filtered = folderFilterOn(f);
  return makeFilter({
    accept: f.accept,
    sources: f.sources,
    folderId: filtered ? 0 : f.folderId,
    noFolder: f.noFolder,
  });
}

export function toggleIn<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}
