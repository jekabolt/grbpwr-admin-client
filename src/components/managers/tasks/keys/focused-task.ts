import { useSyncExternalStore } from 'react';
import type { Task } from '../api/types';

/**
 * The card the keyboard is on (j/k, a click, tab). The board writes it; ⌘K reads it to offer
 * actions on that card. A module store, not context: the palette lives in the shell, outside
 * the board's tree.
 */
let current: Task | null = null;
const listeners = new Set<() => void>();

export function setFocusedTask(task: Task | null) {
  if (current === task) return;
  current = task;
  listeners.forEach((l) => l());
}

export function getFocusedTask(): Task | null {
  return current;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useFocusedTask(): Task | null {
  return useSyncExternalStore(subscribe, getFocusedTask, getFocusedTask);
}

/**
 * True when a key belongs to what the person is typing into, or to a layer above the board:
 * a field, the editor, an open dialog, sheet or popover. Board keys stay silent then.
 */
export function keyIsTaken(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  const t = e.target as HTMLElement | null;
  if (t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))
    return true;
  if (t?.isContentEditable) return true;
  return !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]',
  );
}
