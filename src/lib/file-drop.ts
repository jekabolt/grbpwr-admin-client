import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * WHERE A FILE DROPPED ANYWHERE IN THE WINDOW GOES.
 *
 * One window-wide layer (`FileDropLayer`, mounted once in the authed layout) owns the drag
 * placeholder and the drop. Screens do not draw their own: they register what they accept here.
 *
 * Two kinds of target:
 * - a SCREEN target (`useScreenFileDrop`) — the same callback as the screen's attach button. A
 *   drop anywhere in the window that no slot claimed lands there. The last mounted one wins, so a
 *   modal opened over a page takes the drop from the page under it.
 * - a SLOT (`useFileDropSlot`) — a picture slot with its own drop handler (`useMediaIntake`). It
 *   keeps that handler: a drop ON the slot goes into the slot. Its root carries
 *   `data-file-drop=<label>` so the layer can outline it and name it while the file hovers. When a
 *   screen has no screen target and exactly ONE slot, that slot is the default for a drop
 *   anywhere else; with several, a drop beside them is refused in words.
 *
 * A screen with no enabled target shows no placeholder at all — but the layer still swallows the
 * drop there, so a missed file never replaces the page with itself.
 */

export type ScreenFileDrop = {
  /** Off (no right, read-only, frozen): the target is ignored — no placeholder for it. */
  enabled: boolean;
  /** Same callback as the attach button. Folders are already filtered out. */
  onFiles: (files: File[]) => void;
  /** Where the files go, 1–3 words: "attach to task". */
  label?: string;
  /**
   * Which files this target takes (by name/type). Several screen targets with `accepts` share a
   * drop: each file goes to the topmost target that takes it (a dxf to the import, a csv to the
   * measurements table). Absent — takes everything.
   */
  accepts?: (file: File) => boolean;
  /** `false` when the file is read here and not uploaded: the upload size limit does not apply. */
  uploads?: boolean;
  /** Extra lines under the label (the file library names the topics a batch inherits). */
  lines?: string[];
  /**
   * Takes the raw drop instead of `onFiles` — for a screen that walks dropped FOLDERS itself.
   * Without it a folder is refused in words and only the files go to `onFiles`.
   */
  onDataTransfer?: (dt: DataTransfer) => void;
};

export type FileDropSlot = {
  enabled: boolean;
  /** Takes the files when this slot is the screen's only one and the drop missed it. */
  onFiles: (files: File[]) => void;
  label?: string;
};

type Entry =
  | { id: number; kind: 'screen'; get: () => ScreenFileDrop }
  | { id: number; kind: 'slot'; get: () => FileDropSlot };

let seq = 0;
let entries: Entry[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function add(entry: Entry) {
  entries = [...entries, entry];
  emit();
  return () => {
    entries = entries.filter((e) => e.id !== entry.id);
    emit();
  };
}

/** Re-read the live options (enabled, label) — the layer calls it on every drag step anyway. */
export function nudgeFileDrop() {
  emit();
}

export function subscribeFileDrop(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function fileDropVersion() {
  return entries;
}

export type ResolvedDrop =
  | { kind: 'screen'; target: ScreenFileDrop; others: ScreenFileDrop[] }
  | { kind: 'slot'; target: FileDropSlot }
  | { kind: 'slots'; count: number }
  | null;

/**
 * What a drop OUTSIDE every slot would do right now. `null` — nothing on this screen takes files:
 * no placeholder.
 */
export function resolveFileDrop(): ResolvedDrop {
  const screens = entries
    .filter((e) => e.kind === 'screen' && e.get().enabled)
    .map((e) => e.get() as ScreenFileDrop)
    .reverse();
  if (screens.length) {
    // A target that takes everything hides the ones under it (a modal over a page).
    const all = screens.findIndex((t) => !t.accepts);
    const live = all < 0 ? screens : screens.slice(0, all + 1);
    return { kind: 'screen', target: live[0], others: live.slice(1) };
  }
  const slots = entries.filter((e) => e.kind === 'slot' && e.get().enabled);
  if (slots.length === 1) return { kind: 'slot', target: slots[0].get() as FileDropSlot };
  if (slots.length > 1) return { kind: 'slots', count: slots.length };
  return null;
}

/** Subscribe a component to target changes (the layer re-renders its label with them). */
export function useFileDropTargets() {
  return useSyncExternalStore(subscribeFileDrop, fileDropVersion, fileDropVersion);
}

/** The screen's attach button, reachable by a drop anywhere in the window. */
export function useScreenFileDrop(options: ScreenFileDrop) {
  const live = useRef(options);
  live.current = options;
  // Registered while enabled, and re-registered on every switch-on: a dialog mounted with its page
  // but opened later must land ON TOP of the page, not where its mount put it.
  useEffect(
    () =>
      options.enabled ? add({ id: ++seq, kind: 'screen', get: () => live.current }) : undefined,
    [options.enabled],
  );
  // label changes must reach a placeholder that is already up.
  useEffect(nudgeFileDrop, [options.label, options.lines?.join('\n')]);
}

/**
 * A slot; see the module note. Spread the returned attributes on its root. A slot with its own
 * drop handler keeps it; one without (a button with a hidden input) gets the drop from the layer.
 */
export function useFileDropSlot(options: FileDropSlot) {
  const live = useRef(options);
  live.current = options;
  const id = useRef(0);
  if (!id.current) id.current = ++seq;
  useEffect(
    () =>
      options.enabled ? add({ id: id.current, kind: 'slot', get: () => live.current }) : undefined,
    [options.enabled],
  );
  useEffect(nudgeFileDrop, [options.label]);
  return {
    'data-file-drop': options.enabled ? options.label || 'here' : undefined,
    'data-file-drop-id': options.enabled ? String(id.current) : undefined,
  };
}

/** The slot a drop landed on, when that slot has no handler of its own. */
export function slotById(id: string | null): FileDropSlot | null {
  const e = entries.find((x) => x.kind === 'slot' && String(x.id) === id);
  return e && e.kind === 'slot' && e.get().enabled ? e.get() : null;
}

/**
 * Splits a drop into files and folders. A folder arrives in `dataTransfer.files` as a zero-byte
 * File with an empty type; only `webkitGetAsEntry()` tells it from a real empty file. No entries
 * at all (old browser, odd source) — take `files` as they are.
 */
export function pickDroppedFiles(dt: DataTransfer | null): { files: File[]; folders: string[] } {
  const files: File[] = [];
  const folders: string[] = [];
  const items = Array.from(dt?.items ?? []).filter((i) => i.kind === 'file');
  const got = items.map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
  if (!items.length || got.every((x) => x === null)) {
    return { files: Array.from(dt?.files ?? []), folders };
  }
  items.forEach((item, i) => {
    const entry = got[i];
    if (entry?.isDirectory) {
      folders.push(entry.name);
      return;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  });
  return { files, folders };
}

export const hasDraggedFiles = (dt: DataTransfer | null): boolean =>
  !!dt && Array.from(dt.types ?? []).includes('Files');
