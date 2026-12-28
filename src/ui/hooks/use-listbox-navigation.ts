import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

/** A text field keeps focus while the user moves through matching rows. */
export function useListboxNavigation(query: string, count: number) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const hovering = useRef(false);

  useLayoutEffect(() => {
    if (hovering.current) return;
    const list = listRef.current;
    if (!list) return;
    const viewport = viewportRef.current;
    if (active < 0) {
      (viewport ?? list).scrollTop = 0;
      return;
    }
    const option = list.querySelectorAll<HTMLElement>('[role="option"]')[active];
    if (!option) return;
    const reveal = () => {
      if (!hovering.current) option.scrollIntoView({ block: 'nearest' });
    };
    reveal();
    // A portal can flip above its field and shrink after focus has been restored.
    if (!viewport) return;
    const resize = new ResizeObserver(reveal);
    resize.observe(viewport);
    return () => resize.disconnect();
  }, [active, query, count]);

  function search(value: string) {
    hovering.current = false;
    setActive(value.trim() ? 0 : -1);
  }

  function move(key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End') {
    if (!count) return;
    hovering.current = false;
    if (key === 'Home' || key === 'End') {
      setActive(key === 'Home' ? 0 : count - 1);
      return;
    }
    const step = key === 'ArrowDown' ? 1 : -1;
    setActive((i) => (i < 0 ? (step === 1 ? 0 : count - 1) : (i + step + count) % count));
  }

  // WebKit can dispatch a pointermove at unchanged coordinates after keyboard scrolling.
  // Track the whole picker, including its input and Show more control.
  const mouse = useRef<{ x: number; y: number } | null>(null);
  function onPointerMove(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return;
    const { clientX: x, clientY: y } = event;
    if (mouse.current?.x === x && mouse.current.y === y) return;
    mouse.current = { x, y };
    const row = (event.target as Element).closest<HTMLElement>('[data-option-index]');
    if (!row || !listRef.current?.contains(row)) return;
    hovering.current = true;
    setActive(Number(row.dataset.optionIndex));
  }

  function optionProps(index: number) {
    return { id: id + '-' + index, 'data-option-index': index };
  }

  return {
    active,
    setActive,
    move,
    search,
    optionProps,
    onPointerMove,
    viewportRef,
    listProps: { id, ref: listRef },
    inputProps: {
      'aria-controls': id,
      'aria-activedescendant': active >= 0 && active < count ? id + '-' + active : undefined,
    },
  };
}
