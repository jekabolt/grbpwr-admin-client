import type { LibraryItem } from '../api/types';
import { type FolderNode, folderPath } from '../hooks/useLibraryFolders';
import type { FolderLoc } from './folders';

function extension(name: string | undefined): string {
  const match = /\.([^.]+)$/.exec(name ?? '');
  return match?.[1]?.toLowerCase() ?? '';
}

/** An item's folder, relative to the open place. Direct rows read `here`. */
export function relativeFolderPath(
  byId: Map<number, FolderNode>,
  current: FolderLoc,
  itemFolderId: number | undefined,
): string {
  const id = itemFolderId ?? 0;
  if (!id || id === current) return 'here';
  const target = folderPath(byId, id);
  if (!target.length) return 'here';
  if (typeof current !== 'number') return target.map((node) => node.name).join(' / ');

  const base = folderPath(byId, current);
  const underCurrent = base.every((node, index) => target[index]?.id === node.id);
  const relative = underCurrent ? target.slice(base.length) : target;
  return relative.map((node) => node.name).join(' / ') || 'here';
}

/** Finder's literal kind words. Unknown formats fall back to their extension. */
export function libraryKindWord(item: LibraryItem): string {
  const ext = extension(item.name);
  const contentType = (item.contentType ?? item.file?.contentType ?? '').toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg' || contentType === 'image/jpeg') return 'jpeg image';
  if (ext === 'png' || contentType === 'image/png') return 'png image';
  if (ext === 'pdf' || contentType === 'application/pdf') return 'pdf document';
  if (ext === 'dxf') return 'dxf pattern';
  if (item.type === 'LIBRARY_FILE_TYPE_VIDEO' || contentType.startsWith('video/')) return 'video';
  if (item.type === 'LIBRARY_FILE_TYPE_NOTE' || ext === 'md') return 'note';
  return ext || 'file';
}

/** ISO timestamp to the approved Finder date, for example `12 nov 2026`. */
export function libraryModifiedDate(value: string | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(date)
    .toLowerCase();
}

/** Newest known direct item. Descendants stay unknown until their own branch is opened. */
export function newestModifiedDate(items: LibraryItem[]): string {
  let newest = '';
  for (const item of items) {
    const value = String(item.createdAt ?? '');
    if (value > newest) newest = value;
  }
  return libraryModifiedDate(newest);
}
