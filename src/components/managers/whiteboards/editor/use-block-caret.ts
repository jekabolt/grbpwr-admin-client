import { useLayoutEffect, useRef } from 'react';
import { localCaret } from './use-sticky-mentions';

// Keep the native textarea responsible for input, selection, IME and accessibility.
export function useBlockCaret(enabled: boolean) {
  const field = useRef<HTMLTextAreaElement>(null);
  const block = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const input = field.current,
      cursor = block.current;
    if (!enabled || !input || !cursor || window.matchMedia('(forced-colors: active)').matches)
      return;
    const blink = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? null
      : cursor.animate(
          [
            { opacity: 1 },
            { opacity: 1, offset: 0.56 },
            { opacity: 0, offset: 0.56 },
            { opacity: 0 },
          ],
          {
            duration: 1100,
            iterations: Infinity,
          },
        );
    let composing = false;
    function refresh() {
      if (!input || !cursor) return;
      const show =
        !composing &&
        document.activeElement === input &&
        input.selectionStart === input.selectionEnd;
      cursor.hidden = !show;
      input.style.caretColor = show ? 'transparent' : '';
      if (!show) return;
      const { top, left, height } = localCaret(input);
      cursor.style.height = height + 'px';
      cursor.style.left = Math.min(left, input.clientWidth - cursor.offsetWidth) + 'px';
      cursor.style.top = top + 'px';
      const char = (input.value || input.placeholder).slice(input.selectionStart);
      cursor.textContent = Array.from(char.slice(0, 2))[0] ?? '';
      if (blink) blink.currentTime = 0;
    }
    const start = () => {
      composing = true;
      refresh();
    };
    const end = () => {
      composing = false;
      refresh();
    };
    const events = ['input', 'select', 'focus', 'blur', 'scroll', 'keyup', 'pointerup'];
    for (const name of events) input.addEventListener(name, refresh);
    input.addEventListener('compositionstart', start);
    input.addEventListener('compositionend', end);
    document.addEventListener('selectionchange', refresh);
    const resize = new ResizeObserver(refresh);
    resize.observe(input);
    refresh();
    return () => {
      input.style.caretColor = '';
      blink?.cancel();
      resize.disconnect();
      for (const name of events) input.removeEventListener(name, refresh);
      input.removeEventListener('compositionstart', start);
      input.removeEventListener('compositionend', end);
      document.removeEventListener('selectionchange', refresh);
    };
  }, [enabled]);
  return { field, block };
}
