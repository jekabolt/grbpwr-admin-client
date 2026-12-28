import { useLayoutEffect, useRef } from 'react';
import { localCaret } from './use-sticky-mentions';

// Keep the native textarea responsible for input, selection, IME and accessibility.
export function useBlockCaret(enabled: boolean, pan: (dx: number, dy: number) => void) {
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
    let pending = 0;
    // Measure after React has grown the paper and the native textarea has
    // finished scrolling. Only follow input, never a manual pan or zoom.
    function reveal() {
      if (!input || !cursor || cursor.hidden || document.activeElement !== input) return;
      const root = cursor.closest('[data-whiteboard-editor]');
      if (!root) return;
      const rect = cursor.getBoundingClientRect();
      const visual = window.visualViewport;
      const panel = root.querySelector('[aria-label="Object properties"]')?.getBoundingClientRect();
      const dock = root.querySelector('.whiteboard-dock .dock-sticky')?.getBoundingClientRect();
      const header = root.querySelector('[aria-label="Board"]')?.getBoundingClientRect();
      let top = Math.max(visual?.offsetTop ?? 0, header?.bottom ?? 0) + 12;
      let bottom =
        Math.min(
          dock?.top ?? innerHeight,
          visual ? visual.offsetTop + visual.height : innerHeight,
        ) - 12;
      // The toolbar can flip to the opposite edge as the camera moves.
      // Reserve either landing area for a long note, including Home/End jumps.
      if (panel && panel.left < rect.right && panel.right > rect.left) {
        const reserve = panel.height + 16;
        if (
          input.getBoundingClientRect().height + reserve > bottom - top &&
          bottom - top > 2 * reserve + rect.height
        ) {
          top += reserve;
          bottom -= reserve;
        } else if (panel.top < rect.bottom && panel.bottom > rect.top) {
          if (panel.top + panel.height / 2 < (top + bottom) / 2)
            top = Math.max(top, panel.bottom + 12);
          else bottom = Math.min(bottom, panel.top - 12);
        }
      }
      const left = (visual?.offsetLeft ?? 0) + 12;
      const right = left + (visual?.width ?? innerWidth) - 24;
      const dx = Math.max(0, left - rect.left) + Math.min(0, right - rect.right);
      const dy = Math.max(0, top - rect.top) + Math.min(0, bottom - rect.bottom);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) pan(dx, dy);
    }
    function follow() {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(reveal);
    }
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
      follow();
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
    window.visualViewport?.addEventListener('resize', follow);
    refresh();
    return () => {
      input.style.caretColor = '';
      blink?.cancel();
      resize.disconnect();
      window.visualViewport?.removeEventListener('resize', follow);
      cancelAnimationFrame(pending);
      for (const name of events) input.removeEventListener(name, refresh);
      input.removeEventListener('compositionstart', start);
      input.removeEventListener('compositionend', end);
      document.removeEventListener('selectionchange', refresh);
    };
  }, [enabled, pan]);
  return { field, block };
}
