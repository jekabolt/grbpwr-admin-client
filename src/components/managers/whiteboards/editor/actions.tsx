import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { Button, Close, Input } from 'ui';
import { cn } from 'lib/utility';
import { basicShapes, type ObjectKind, type Shape } from '../model/objects';
import type { MenuEntry } from './board-menu';
import type { Tool } from './use-camera';

// FigJam's actions palette (⌘K, ⌘/): a white panel the width of the dock, sitting on it. Empty,
// it offers Recents and Suggestions; typed into, it searches every command —
// the tools, "Create new …" for what can be placed, and the main menu — with the ones that do
// not apply to the selection greyed out.

type Row = { label: string; keys?: string; disabled?: boolean; checked?: boolean; run: () => void };

const TOOLS: [name: string, tool: Tool, keys?: string][] = [
  ['Sticky note', 'sticky', 'S'],
  ['Text', 'text', 'T'],
  ['Section', 'section', '⇧S'],
  ['Table', 'table', '⇧T'],
  ['Code block', 'code', '`'],
  ['Marker', 'marker', 'M'],
  ['Highlighter', 'highlighter', '⇧M'],
  ['Washi tape', 'tape', 'W'],
  ['Eraser', 'eraser', '⇧⌫'],
  ['Line', 'line', 'L'],
  ['Connector', 'elbow', 'X'],
  ['Sticker', 'stamp', 'E'],
  ['Comment', 'comment', 'C'],
  ['Mind map', 'mindmap'],
  ['Timer', 'timer'],
];
/** Tools whose object can be dropped straight onto the view, FigJam's "Create new …". */
const PLACEABLE: (Tool & ObjectKind)[] = [
  'sticky',
  'text',
  'section',
  'table',
  'code',
  'stamp',
  'comment',
  'mindmap',
  'timer',
  'shape',
];
const SHAPE_KEYS: Partial<Record<Shape, string>> = { Rectangle: 'R', Ellipse: 'O' };
const SUGGESTIONS = ['Find', 'Select all', 'Undo'];

/** The runnable leaves of a menu tree; a disabled submenu disables what is under it. */
function leaves(entries: MenuEntry[], off = false): Row[] {
  return entries.flatMap((e): Row[] => {
    if (e === 'divider') return [];
    if (e.items) return leaves(e.items, off || e.disabled);
    return [{ ...e, disabled: off || e.disabled }];
  });
}

export function BoardActions({
  commands,
  use,
  create,
  recent,
  remember,
  close,
}: {
  commands: MenuEntry[];
  use: (tool: Tool, shape?: Shape) => void;
  create: (kind: ObjectKind, shape?: Shape) => void;
  recent: string[];
  remember: (label: string) => void;
  close: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [query, search] = useState('');
  const [index, highlight] = useState(0);
  useEffect(() => {
    // A press anywhere else closes it; the dock's Actions button toggles it on its own.
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      if (!panel.current?.contains(target) && !target.closest?.('[aria-label=Actions]')) close();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [close]);

  const tool = (name: string, t: Tool, keys?: string, shape?: Shape): Row[] => {
    const kind = PLACEABLE.find((k) => k === t);
    return [
      { label: name, keys, run: () => use(t, shape) },
      ...(kind
        ? [{ label: `Create new ${name.toLowerCase()}`, run: () => create(kind, shape) }]
        : []),
    ];
  };
  const all = new Map(
    [
      ...TOOLS.flatMap(([name, t, keys]) => tool(name, t, keys)),
      ...basicShapes.flatMap((s) => tool(s, 'shape', SHAPE_KEYS[s], s)),
      ...leaves(commands),
    ].map((r) => [r.label, r]),
  );
  const pick = (labels: string[]) => labels.flatMap((l) => all.get(l) ?? []);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sections: [string, Row[]][] = words.length
    ? [['', [...all.values()].filter((r) => words.every((w) => r.label.toLowerCase().includes(w)))]]
    : [
        ['Recents', pick(recent)],
        ['Suggestions', pick(SUGGESTIONS.filter((l) => !recent.includes(l)))],
      ];
  const found = sections.flatMap(([, rows]) => rows);
  const enabled = found.filter((r) => !r.disabled);
  const current = enabled[Math.min(index, enabled.length - 1)];

  const ticks = found.some((row) => row.checked !== undefined);
  const activeId = current ? listId + '-' + found.indexOf(current) : undefined;

  // Focus stays in the input. Move only the results, never the canvas behind them.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    if (index === 0) box.scrollTop = 0;
    const active = box.querySelector('[aria-selected="true"]');
    if (!active) return;
    const bounds = box.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top) box.scrollTop -= bounds.top - row.top;
    else if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [activeId, index, query]);

  function run(row: Row) {
    remember(row.label);
    close();
    row.run();
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && enabled.length) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      highlight((i) => (Math.min(i, enabled.length - 1) + step + enabled.length) % enabled.length);
    } else if (e.key === 'Enter' && current) {
      e.preventDefault();
      run(current);
    }
  }
  return (
    <div
      ref={panel}
      role='dialog'
      aria-label='Actions'
      className='absolute inset-x-0 bottom-full z-10 mb-2 flex max-h-[min(20rem,55dvh)] flex-col bg-bgColor p-2 text-small text-textColor border border-textColor'
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <div className='relative flex shrink-0 items-center'>
        <Input
          ref={field}
          name='quick-action'
          aria-label='Search actions'
          aria-controls={listId}
          aria-activedescendant={activeId}
          inputMode='search'
          placeholder='search actions'
          autoFocus
          value={query}
          className='flex-1 pr-11'
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            search(e.target.value);
            highlight(0);
          }}
          onKeyDown={key}
        />
        {query && (
          <Close
            aria-label='Clear search'
            onClick={() => {
              search('');
              highlight(0);
              field.current?.focus();
            }}
            className='absolute right-0'
          />
        )}
      </div>
      {/* A new query must not inherit momentum from a swipe on the previous results. */}
      <div
        key={query}
        ref={list}
        id={listId}
        role='listbox'
        aria-label='Actions'
        className='mt-1 min-h-0 overflow-y-auto overscroll-contain'
      >
        {sections.map(
          ([title, rows]) =>
            rows.length > 0 && (
              <div key={title} role='group' aria-label={title || 'Results'}>
                {title && (
                  <p className='px-2 pb-1 pt-3 text-micro uppercase tracking-label text-labelColor'>
                    {title}
                  </p>
                )}
                {rows.map((row) => (
                  <Button
                    key={row.label}
                    role='option'
                    id={listId + '-' + found.indexOf(row)}
                    aria-selected={row === current}
                    disabled={row.disabled}
                    onPointerMove={(e) => {
                      if (e.pointerType !== 'mouse') return;
                      // WebKit can send a move under a stationary mouse when
                      // the arrow keys scroll the highlighted option into view.
                      const { clientX: x, clientY: y } = e;
                      if (pointer.current?.x === x && pointer.current.y === y) return;
                      pointer.current = { x, y };
                      if (!row.disabled) highlight(enabled.indexOf(row));
                    }}
                    onClick={() => run(row)}
                    className={cn(
                      'ui-menu-row flex min-h-8 w-full items-center gap-2 [@media(pointer:coarse)]:min-h-11 px-2 text-left disabled:text-labelColor disabled:opacity-60',
                      row === current && 'bg-pageBg',
                    )}
                  >
                    {ticks && (
                      <span aria-hidden className='w-4 shrink-0'>
                        {row.checked ? '✓' : ''}
                      </span>
                    )}
                    <span className='flex-1 uppercase'>{row.label}</span>
                    {row.keys && <span className='text-labelColor'>{row.keys}</span>}
                  </Button>
                ))}
              </div>
            ),
        )}
        {words.length > 0 && !found.length && (
          <p className='px-2 py-3 text-labelColor'>No results</p>
        )}
      </div>
    </div>
  );
}
