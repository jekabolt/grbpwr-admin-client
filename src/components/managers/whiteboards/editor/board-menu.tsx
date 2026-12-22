import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'ui';
import type { Point } from '../model/camera';

// FigJam's right-click menu: dark 1E1E1E, radius 13, rows 24 high with the key in grey on the
// right, groups split by a hairline. Rendered into <body> so a menu opened from inside the
// board's foreignObject is not scaled or clipped with it.

export type MenuItem = { label: string; keys?: string; run: () => void; disabled?: boolean };
export type MenuEntry = MenuItem | 'divider';

export function BoardMenu({
  at,
  items,
  label,
  close,
}: {
  at: Point;
  items: MenuEntry[];
  label: string;
  close: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  // Keep the whole menu on screen: flip left or up when it would run past an edge.
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({
      x: Math.min(at.x, window.innerWidth - box.width - 8),
      y: at.y + box.height > window.innerHeight - 8 ? Math.max(8, at.y - box.height) : at.y,
    });
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [at]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [close]);
  const rows = items.filter((e, i) => e !== 'divider' || (i > 0 && items[i - 1] !== 'divider'));
  return createPortal(
    <div
      ref={menu}
      role='menu'
      aria-label={label}
      className='figjam fixed z-50 grid min-w-56 rounded-(--fj-radius) bg-(--fj-dark) p-2 text-small text-(--fj-surface) shadow-(--fj-elevation-dark)'
      style={{ left: place.x, top: place.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const buttons = Array.from(menu.current?.querySelectorAll('button:not(:disabled)') ?? []);
          const i = buttons.indexOf(document.activeElement as Element);
          const next =
            buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
          (next as HTMLButtonElement | undefined)?.focus();
        }
      }}
    >
      {rows.map((entry, i) =>
        entry === 'divider' ? (
          <span key={i} aria-hidden className='my-1.5 h-px bg-(--fj-dark-line)' />
        ) : (
          <Button
            key={entry.label}
            role='menuitem'
            disabled={entry.disabled}
            onClick={() => {
              close();
              entry.run();
            }}
            className='flex h-6 items-center justify-between gap-6 rounded-(--fj-radius-small) px-2 text-left text-(--fj-surface) hover:bg-(--fj-select) focus-visible:bg-(--fj-select) focus-visible:outline-0 press:bg-(--fj-select) press:text-(--fj-surface) disabled:opacity-40'
          >
            {entry.label}
            {entry.keys && <span className='text-(--fj-on-dark-muted)'>{entry.keys}</span>}
          </Button>
        ),
      )}
    </div>,
    document.body,
  );
}
