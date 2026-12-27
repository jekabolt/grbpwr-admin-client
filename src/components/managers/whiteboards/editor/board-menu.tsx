import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'ui';
import { cn } from 'lib/utility';
import type { Point } from '../model/camera';

// The main and context menus share compact command rows with the
// key in grey on the right, groups split by a hairline, a › row opens its submenu beside it.
// Rendered into <body> so a menu opened from inside the board's foreignObject is not scaled or
// clipped with it.

export type MenuItem = {
  label: string;
  keys?: string;
  disabled?: boolean;
  /** Shows a tick in front: a View option that is on. */
  checked?: boolean;
} & ({ run: () => void; items?: never } | { items: MenuEntry[]; run?: never });
export type MenuEntry = MenuItem | 'divider';

const ROW =
  'ui-hit flex min-h-8 w-full items-center gap-2 px-2 text-left text-textColor hover:bg-pageBg focus-visible:bg-pageBg press:translate-y-0 disabled:text-borderColor disabled:hover:bg-transparent';
const LIST = 'grid min-w-56 border border-textColor bg-bgColor p-1 text-small text-textColor';

/** The rows of one menu level; a row with items opens the next level on hover or →. */
function MenuList({
  items,
  label,
  close,
  back,
  drill,
  className,
}: {
  items: MenuEntry[];
  label: string;
  close: () => void;
  /** Closes this level only: ← in a submenu returns to its row. */
  back?: () => void;
  drill?: (item: MenuItem) => void;
  className?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [leftward, setLeftward] = useState(false);
  const rows = items.filter((e, i) => e !== 'divider' || (i > 0 && items[i - 1] !== 'divider'));
  // The tick column only exists in a list that has options to tick, as in FigJam's View menu.
  const ticks = rows.some((e) => e !== 'divider' && e.checked !== undefined);
  const own = () =>
    Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(':scope > div > button') ?? [],
    ).filter((b) => !b.disabled);
  function openSub(entry: MenuItem, row: HTMLElement) {
    if (drill) return drill(entry);
    // A submenu that would run off the right edge opens to the left instead.
    setLeftward(row.getBoundingClientRect().right + 240 > window.innerWidth);
    setOpen(entry.label);
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target instanceof Element && e.target.closest('[role=menu]') !== list.current) return;
    e.stopPropagation();
    const buttons = own();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'ArrowRight' && i >= 0 && buttons[i].getAttribute('aria-haspopup')) {
      e.preventDefault();
      buttons[i].click();
    } else if (e.key === 'ArrowLeft' && back) {
      e.preventDefault();
      back();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
  return (
    <div
      ref={list}
      role='menu'
      aria-label={label}
      className={cn(LIST, className)}
      onKeyDown={key}
      onContextMenu={(e) => e.preventDefault()}
    >
      {drill && back && (
        <div>
          <Button role='menuitem' onClick={back} className={ROW}>
            <span aria-hidden>‹</span> Back
          </Button>
        </div>
      )}
      {rows.map((entry, i) =>
        entry === 'divider' ? (
          <span key={i} aria-hidden className='my-1.5 h-px bg-borderColor' />
        ) : (
          <div
            key={entry.label}
            className='relative'
            onPointerEnter={
              drill
                ? undefined
                : (e) =>
                    entry.items && !entry.disabled ? openSub(entry, e.currentTarget) : setOpen(null)
            }
          >
            <Button
              role='menuitem'
              aria-haspopup={entry.items ? 'menu' : undefined}
              aria-expanded={entry.items ? open === entry.label : undefined}
              disabled={entry.disabled}
              onClick={(e: { currentTarget: HTMLElement }) => {
                if (entry.items) return openSub(entry, e.currentTarget);
                close();
                entry.run();
              }}
              className={cn(ROW, open === entry.label && 'bg-pageBg')}
            >
              {ticks && (
                <span aria-hidden className='w-3 shrink-0'>
                  {entry.checked ? '✓' : ''}
                </span>
              )}
              <span className='flex-1'>{entry.label}</span>
              {entry.keys && <span className='text-labelColor'>{entry.keys}</span>}
              {entry.items && <span aria-hidden>›</span>}
            </Button>
            {entry.items && open === entry.label && (
              <MenuList
                items={entry.items}
                label={entry.label}
                close={close}
                back={() => {
                  setOpen(null);
                  own()
                    .find((b) => b.textContent?.includes(entry.label))
                    ?.focus();
                }}
                className={cn(
                  'absolute -top-2 z-10',
                  leftward ? 'right-full mr-1' : 'left-full ml-1',
                )}
              />
            )}
          </div>
        ),
      )}
    </div>
  );
}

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
  // A second floating panel can fall off a narrow screen. Touch users also need a way
  // back from a submenu without hovering a different row.
  const [path, setPath] = useState<string[]>([]);
  const compact = window.matchMedia('(pointer: coarse), (max-width: 48rem)').matches;
  const level = path.reduce<MenuEntry[]>((entries, name) => {
    const next = entries.find((entry) => entry !== 'divider' && entry.label === name);
    return next && next !== 'divider' && next.items ? next.items : entries;
  }, items);
  // Keep the whole menu on screen: flip left or up when it would run past an edge.
  useLayoutEffect(() => {
    const position = () => {
      const box = menu.current?.getBoundingClientRect();
      if (!box) return;
      setPlace({
        x: Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8)),
        y: at.y + box.height > window.innerHeight - 8 ? Math.max(8, at.y - box.height) : at.y,
      });
    };
    position();
    window.addEventListener('resize', position);
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => window.removeEventListener('resize', position);
  }, [at, path]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [close]);
  return createPortal(
    <div ref={menu} className='fixed z-50' style={{ left: place.x, top: place.y }}>
      <MenuList
        key={path.join('/')}
        items={level}
        label={path.at(-1) ?? label}
        close={close}
        className={
          compact
            ? 'max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain'
            : undefined
        }
        drill={compact ? (entry) => setPath((prev) => [...prev, entry.label]) : undefined}
        back={path.length ? () => setPath((prev) => prev.slice(0, -1)) : undefined}
      />
    </div>,
    document.body,
  );
}
