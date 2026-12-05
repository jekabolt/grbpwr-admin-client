/**
 * Keys typed before a lazily loaded editor is on the page.
 *
 * `/files/new-note` is a lazy route: between the click (or the page load) and the editor's
 * mount there is no text field, so the first keystrokes went nowhere. `startEarlyKeys` collects
 * plain typing while nothing editable has focus; the editor takes the text with `takeEarlyKeys`
 * once it is there. The listener stops on take, or by itself after a few seconds.
 */

const MAX_MS = 10_000;

let buffer = '';
let stopTimer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function editable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function onKeyDown(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
  if (editable(e.target) || editable(document.activeElement)) return;
  if (e.key.length === 1) buffer += e.key;
  else if (e.key === 'Enter') buffer += '\n';
  else if (e.key === 'Backspace') buffer = buffer.slice(0, -1);
  else return;
  e.preventDefault();
}

function stop() {
  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = undefined;
  if (listening) window.removeEventListener('keydown', onKeyDown, true);
  listening = false;
}

/** Start collecting (again): a fresh buffer and a fresh time limit. */
export function startEarlyKeys(): void {
  if (typeof window === 'undefined') return;
  stop();
  buffer = '';
  window.addEventListener('keydown', onKeyDown, true);
  listening = true;
  stopTimer = setTimeout(() => {
    stop();
    buffer = '';
  }, MAX_MS);
}

/** What was typed so far; collecting stops. */
export function takeEarlyKeys(): string {
  stop();
  const text = buffer;
  buffer = '';
  return text;
}
