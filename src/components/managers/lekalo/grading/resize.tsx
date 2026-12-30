import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

// The preference belongs to this device, never to the pattern or its Undo stack.
function preference(key: string) {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* Private browsing can disable storage. */
  }
}

type Bounds = { min: number; max: number; value: number; key: string };
type Drag = { id: number; start: number; at: number; previous: string };

// Consecutive key events can arrive before ResizeObserver reports the previous step.
function panelSize(handle: HTMLDivElement, horizontal: boolean) {
  const desk = handle.parentElement!;
  const rect = handle.getBoundingClientRect();
  return Math.round(
    horizontal
      ? desk.querySelector('.grade-footer')!.getBoundingClientRect().top - rect.top
      : desk.getBoundingClientRect().right - rect.left,
  );
}

export function GradeDivider({
  horizontal = false,
  expanded,
}: {
  horizontal?: boolean;
  expanded: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [bounds, setBounds] = useState<Bounds>();
  const variable = horizontal ? '--grade-rules-height' : '--grade-side-width';
  const orientation = horizontal ? 'horizontal' : 'vertical';
  const name = horizontal ? 'Resize Rules height' : 'Resize grading sidebar';

  useLayoutEffect(() => {
    const el = ref.current;
    const desk = el?.parentElement;
    if (!el || !desk) return;
    const sheet = desk.firstElementChild!;
    const footer = desk.querySelector('.grade-footer')!;
    const header = desk.querySelector('.grade-header')!;
    const coarse = matchMedia('(any-pointer:coarse)');
    const narrow = matchMedia(
      '(width < 38rem), (width < 49rem) and (height > 31rem), (width < 49rem) and (not (any-pointer: coarse))',
    );
    let current = '';
    const measure = () => {
      const tablet = coarse.matches || narrow.matches;
      const key = [
        'lekalo.grading',
        horizontal ? 'height' : 'width',
        narrow.matches ? 'portrait' : tablet ? 'tablet' : 'desktop',
        expanded ? 'expanded' : 'normal',
      ].join('.');
      const size = desk.getBoundingClientRect();
      const room =
        size.height - footer.getBoundingClientRect().height - header.getBoundingClientRect().height;
      const max = Math.floor(
        horizontal
          ? Math.max(120, Math.min(room * 0.7, room - (narrow.matches ? 248 : 150)))
          : Math.max(200, Math.min(size.width * 0.62, size.width - 320)),
      );
      const min = Math.min(
        max,
        horizontal ? (expanded ? 304 : 196) : tablet ? 200 : expanded ? 452 : 240,
      );
      if (key !== current) {
        current = key;
        drag.current = null;
        desk.style.removeProperty(variable);
      }
      if (!drag.current) {
        const preferred = preference(key);
        if (preferred !== undefined)
          desk.style.setProperty(variable, Math.min(max, Math.max(min, preferred)) + 'px');
      }
      const value = panelSize(el, horizontal);
      setBounds((prev) =>
        prev?.value === value && prev.min === min && prev.max === max && prev.key === key
          ? prev
          : { key, min, max, value },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [desk, sheet, footer, header]) observer.observe(node);
    coarse.addEventListener('change', measure);
    narrow.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      coarse.removeEventListener('change', measure);
      narrow.removeEventListener('change', measure);
      desk.style.removeProperty(variable);
    };
  }, [expanded, horizontal, variable]);

  function apply(value: number | undefined, save: boolean) {
    const el = ref.current;
    if (!el?.parentElement || !bounds) return;
    const next =
      value === undefined
        ? undefined
        : Math.round(Math.max(bounds.min, Math.min(bounds.max, value)));
    if (next === undefined) el.parentElement.style.removeProperty(variable);
    else el.parentElement.style.setProperty(variable, next + 'px');
    if (save) {
      try {
        if (next === undefined) localStorage.removeItem(bounds.key);
        else localStorage.setItem(bounds.key, String(next));
      } catch {
        /* The current layout still works without persistent storage. */
      }
    }
  }
  const cancel = useCallback(() => {
    const start = drag.current;
    drag.current = null;
    if (!start) return;
    const el = ref.current;
    if (el?.hasPointerCapture(start.id)) el.releasePointerCapture(start.id);
    el?.parentElement?.style.setProperty(variable, start.previous);
  }, [variable]);
  function move(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || e.pointerId !== start.id) return;
    const end = e.type === 'pointerup';
    if (end) drag.current = null;
    apply(start.start + start.at - (horizontal ? e.clientY : e.clientX), end);
    e.stopPropagation();
  }
  useLayoutEffect(() => {
    // Resizing while typing keeps focus in the field. Escape belongs to the
    // drag until the handle is released, then to the unfinished number.
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || !drag.current || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [cancel]);
  return (
    <div
      ref={ref}
      className='grade-divider-handle'
      data-cad-resize={orientation}
      role='separator'
      aria-label={name}
      title={name + ' · Double-click to reset'}
      aria-orientation={orientation}
      tabIndex={0}
      aria-valuenow={bounds?.value}
      aria-valuetext={bounds && bounds.value + ' px'}
      aria-valuemin={bounds?.min}
      aria-valuemax={bounds?.max}
      onPointerDown={(e) => {
        if (!bounds || e.button !== 0 || !e.isPrimary || drag.current) return;
        e.preventDefault();
        e.stopPropagation();
        const el = e.currentTarget;
        if (!document.activeElement?.matches('#lekalo-grade-studio input[data-grade-axis]'))
          el.focus({ preventScroll: true });
        el.setPointerCapture(e.pointerId);
        drag.current = {
          id: e.pointerId,
          at: horizontal ? e.clientY : e.clientX,
          start: panelSize(el, horizontal),
          previous: el.parentElement!.style.getPropertyValue(variable),
        };
      }}
      onPointerMove={move}
      onPointerUp={move}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onBlur={cancel}
      onDoubleClick={() => apply(undefined, true)}
      onKeyDown={(e) => {
        if (!bounds) return;
        const step = e.shiftKey ? 1 : 16;
        const key = e.key;
        if (key === 'Escape') cancel();
        else if (key === 'Enter') apply(undefined, true);
        else if (key === 'Home' || key === 'End')
          apply(key === 'Home' ? bounds.min : bounds.max, true);
        else if (key === (horizontal ? 'ArrowUp' : 'ArrowLeft'))
          apply(panelSize(e.currentTarget, horizontal) + step, true);
        else if (key === (horizontal ? 'ArrowDown' : 'ArrowRight'))
          apply(panelSize(e.currentTarget, horizontal) - step, true);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}
