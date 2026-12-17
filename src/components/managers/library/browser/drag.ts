import { type LibraryRef, refKey } from '../api/types';

/** The drag payload type: tiles dragged inside the library, never files from the desktop. */
export const LIBRARY_DRAG_TYPE = 'application/x-grbpwr-library-refs';

/**
 * What a drag carries: the whole selection when the grabbed tile is in it, otherwise the
 * grabbed tile alone (the selection stays as it was).
 */
export function dragRefs(grabbed: LibraryRef, selected: LibraryRef[]): LibraryRef[] {
  const key = refKey(grabbed);
  return selected.some((r) => refKey(r) === key) ? selected : [grabbed];
}

/** What one drag carries: library rows and folders, moved together on one drop. */
export type DragPayload = { refs: LibraryRef[]; folderIds: number[] };

/** The grabbed tile: a library row or a folder. */
export type DragGrab = { ref: LibraryRef } | { folderId: number };

/** A folder's parent (0 = root); undefined for a folder the browser does not know. */
export type ParentOf = (id: number) => number | undefined;

/**
 * What a drag carries: the whole selection (rows and folders) when the grabbed tile is in it,
 * otherwise the grabbed tile alone.
 */
export function dragPayload(
  grabbed: DragGrab,
  selectedRefs: LibraryRef[],
  selectedFolders: number[],
): DragPayload {
  const inSelection =
    'ref' in grabbed
      ? selectedRefs.some((r) => refKey(r) === refKey(grabbed.ref))
      : selectedFolders.includes(grabbed.folderId);
  if (inSelection) return { refs: selectedRefs, folderIds: selectedFolders };
  return 'ref' in grabbed
    ? { refs: [grabbed.ref], folderIds: [] }
    : { refs: [], folderIds: [grabbed.folderId] };
}

/** The drag's data string: row keys and `folder:<id>`, comma separated. */
export function encodePayload(p: DragPayload): string {
  return [...p.refs.map(refKey), ...p.folderIds.map((id) => `folder:${id}`)].join(',');
}

/** True when `id` is `ancestor` itself or lies anywhere under it. */
export function isSelfOrUnder(id: number, ancestor: number, parentOf: ParentOf): boolean {
  const seen = new Set<number>();
  let cur: number | undefined = id;
  while (cur && !seen.has(cur)) {
    if (cur === ancestor) return true;
    seen.add(cur);
    cur = parentOf(cur);
  }
  return false;
}

/**
 * Whether the payload may land in `target` (0 = root): never a dragged folder into itself or
 * into a folder under it. An empty payload lands nowhere.
 */
export function canDropOn(p: DragPayload, target: number, parentOf: ParentOf): boolean {
  if (!p.refs.length && !p.folderIds.length) return false;
  return !p.folderIds.some((f) => isSelfOrUnder(target, f, parentOf));
}

/**
 * The calls of a drop on `target`: rows go by one `moveItems`, folders one by one. A folder
 * already in `target`, or travelling inside a dragged parent, needs no call.
 */
export function planDrop(p: DragPayload, target: number, parentOf: ParentOf): DragPayload {
  const dragged = new Set(p.folderIds);
  const insideDragged = (f: number) => {
    const parent = parentOf(f);
    return !!parent && [...dragged].some((d) => d !== f && isSelfOrUnder(parent, d, parentOf));
  };
  return {
    refs: p.refs,
    folderIds: p.folderIds.filter((f) => (parentOf(f) ?? 0) !== target && !insideDragged(f)),
  };
}

/** Edge band where a drag scrolls the page, px. */
export const EDGE_ZONE = 96;
/** Fastest scroll, at the very edge, px per frame. */
export const EDGE_MAX_SPEED = 28;
/** The top band that jumps to the top after a hold, px. */
export const TOP_JUMP_ZONE = 36;
/** Hold time in the top band before the jump, ms. */
export const TOP_JUMP_HOLD_MS = 500;

/**
 * Scroll step for a drag at `y` inside a viewport `[top, bottom]`: negative near the top,
 * positive near the bottom, 0 elsewhere; quadratic, so it is slow at the band's inner edge and
 * fast at the viewport edge.
 */
export function edgeScrollStep(
  y: number,
  top: number,
  bottom: number,
  zone = EDGE_ZONE,
  max = EDGE_MAX_SPEED,
): number {
  if (bottom - top <= 2 * zone) zone = Math.max(1, (bottom - top) / 4);
  const fromTop = y - top;
  const fromBottom = bottom - y;
  const ramp = (d: number) => {
    const t = 1 - Math.max(0, d) / zone;
    return Math.max(1, Math.round(max * t * t));
  };
  if (fromTop < zone) return -ramp(fromTop);
  if (fromBottom < zone) return ramp(fromBottom);
  return 0;
}
