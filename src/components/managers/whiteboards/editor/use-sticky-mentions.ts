import { useRef, useState, type KeyboardEvent } from 'react';
import { filterPeople, mentionAt, type MentionUi } from 'components/shared/markdown-editor/mention';
import { useMentionPeople } from 'components/shared/markdown-editor/use-mention';

// The textarea sits in a zoomed SVG. Measure the wrapped text in local units,
// then convert the caret to viewport coordinates for the shared people popup.
export function localCaret(field: HTMLTextAreaElement) {
  const mirror = document.createElement('div');
  const css = getComputedStyle(field);
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    left: 0,
    top: 0,
    width: field.clientWidth + 'px',
    fontFamily: css.fontFamily,
    fontSize: css.fontSize,
    fontWeight: css.fontWeight,
    fontStyle: css.fontStyle,
    wordSpacing: css.wordSpacing,
    lineHeight: css.lineHeight,
    letterSpacing: css.letterSpacing,
    whiteSpace: field.wrap === 'off' ? 'pre' : 'pre-wrap',
    overflowWrap: 'break-word',
    textAlign: css.textAlign,
  });
  mirror.textContent = field.value.slice(0, field.selectionStart);
  const marker = document.createElement('span');
  marker.textContent = field.value.slice(field.selectionStart) || '\u200b';
  mirror.append(marker);
  // A body mutation on every keystroke invalidates the entire board in WebKit.
  // Keep the measuring node beside the canvas, outside its zoom transform.
  (field.closest('[data-whiteboard-editor]') ?? document.body).append(mirror);
  const left = marker.offsetLeft - field.scrollLeft;
  const height = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.4;
  const top = Math.round(marker.offsetTop / height) * height - field.scrollTop;
  mirror.remove();
  return { left, top, height };
}

function caret(field: HTMLTextAreaElement) {
  const pos = localCaret(field);
  const rect = field.getBoundingClientRect();
  return {
    left: rect.left + (pos.left * rect.width) / field.offsetWidth,
    top: rect.top + (pos.top * rect.height) / field.offsetHeight,
    height: (pos.height * rect.height) / field.offsetHeight,
  };
}

export function useStickyMentions(enabled: boolean) {
  const { people, me } = useMentionPeople();
  const [trigger, setTrigger] = useState<{
    field: HTMLTextAreaElement;
    from: number;
    to: number;
    query: string;
    left: number;
    top: number;
    height: number;
  } | null>(null);
  const dismissed = useRef<typeof trigger>(null);
  const [index, setIndex] = useState(0);
  const items = trigger ? filterPeople(people, trigger.query, me) : [];
  function refresh(field: HTMLTextAreaElement) {
    if (!enabled) return;
    const { selectionStart: start, selectionEnd: end } = field;
    const match =
      start === end && mentionAt(field.value.slice(Math.max(0, start - 48), start), start);
    // Selection events after Escape must not reopen the same suggestion.
    const prev = dismissed.current;
    if (match && prev?.field === field && prev.from === match.from && prev.query === match.query)
      return;
    dismissed.current = null;
    if (!match) return setTrigger(null);
    if (trigger?.from !== match.from || trigger.query !== match.query) setIndex(0);
    setTrigger({ field, ...match, ...caret(field) });
  }
  function pick(i: number) {
    if (!trigger || !items[i]) return;
    const { field, from, to } = trigger;
    setTrigger(null);
    field.setRangeText('@' + items[i].handle + ' ', from, to, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus({ preventScroll: true });
  }
  const ui: MentionUi | null =
    trigger && items.length
      ? {
          items,
          index: Math.min(index, items.length - 1),
          query: trigger.query,
          left: trigger.left,
          top: trigger.top,
          height: trigger.height,
          pick,
          dismiss: () => {
            dismissed.current = trigger;
            setTrigger(null);
          },
        }
      : null;
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!ui || e.nativeEvent.isComposing) return false;
    switch (e.key) {
      case 'ArrowDown':
        setIndex(Math.min(ui.index + 1, items.length - 1));
        break;
      case 'ArrowUp':
        setIndex(Math.max(0, ui.index - 1));
        break;
      case 'Enter':
      case 'Tab':
        pick(ui.index);
        break;
      case 'Escape':
        ui.dismiss();
        break;
      default:
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  return { ui, refresh, onKeyDown };
}
