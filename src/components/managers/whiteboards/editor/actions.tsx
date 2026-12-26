import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Button, Close, Input } from 'ui';
import { cn } from 'lib/utility';
import { shapes, type ObjectKind, type Shape } from '../model/objects';
import type { MenuEntry } from './board-menu';
import type { Tool } from './use-camera';

// FigJam's actions palette (⌘K, ⌘/): a white panel the width of the dock, sitting on it. Empty,
// it offers Recents, Suggestions and Common settings; typed into, it searches every command —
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
  ['Stamp', 'stamp', 'E'],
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
const SETTINGS = ['Keyboard shortcuts'];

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
      ...shapes.flatMap((s) => tool(s, 'shape', SHAPE_KEYS[s], s)),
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
        ['Common settings', pick(SETTINGS)],
      ];
  const found = sections.flatMap(([, rows]) => rows);
  const enabled = found.filter((r) => !r.disabled);
  const current = enabled[Math.min(index, enabled.length - 1)];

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
      className='absolute inset-x-0 bottom-full mb-2 flex h-[min(340px,60vh)] flex-col rounded-(--fj-radius) bg-(--fj-surface) p-2 text-small text-(--fj-ink) shadow-(--fj-elevation-400)'
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <div className='flex h-8 shrink-0 items-center gap-2 [@media(pointer:coarse)]:h-11 rounded-(--fj-radius-small) bg-(--fj-hover) px-2'>
        <svg
          aria-hidden
          width='16'
          height='16'
          viewBox='0 0 16 16'
          fill='none'
          stroke='currentColor'
          className='shrink-0 text-(--fj-ink-muted)'
        >
          <circle cx='7' cy='7' r='4.5' />
          <path d='M10.5 10.5L14 14' />
        </svg>
        <Input
          name='quick-action'
          aria-label='Search actions'
          inputMode='search'
          placeholder='search'
          autoFocus
          value={query}
          className='h-8 flex-1 border-0 bg-transparent p-0'
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            search(e.target.value);
            highlight(0);
          }}
          onKeyDown={key}
        />
        {query && (
          <Close
            aria-label='Clear search'
            onClick={() => search('')}
            className='text-(--fj-ink-muted)'
          />
        )}
      </div>
      <div role='listbox' aria-label='Actions' className='mt-1 overflow-auto'>
        {sections.map(
          ([title, rows]) =>
            rows.length > 0 && (
              <div key={title} role='group' aria-label={title || 'Results'}>
                {title && <p className='px-2 pb-1 pt-3 text-nano text-(--fj-ink-muted)'>{title}</p>}
                {rows.map((row) => (
                  <Button
                    key={row.label}
                    role='option'
                    aria-selected={row === current}
                    disabled={row.disabled}
                    onPointerEnter={() => !row.disabled && highlight(enabled.indexOf(row))}
                    onClick={() => run(row)}
                    className={cn(
                      'flex h-8 w-full items-center gap-2 [@media(pointer:coarse)]:h-11 rounded-(--fj-radius-small) px-2 text-left disabled:text-(--fj-ink-muted) disabled:opacity-60',
                      row === current && 'bg-(--fj-hover)',
                    )}
                  >
                    <span aria-hidden className='w-4 shrink-0'>
                      {row.checked ? '✓' : ''}
                    </span>
                    <span className='flex-1'>{row.label}</span>
                    {row.keys && <span className='text-(--fj-ink-muted)'>{row.keys}</span>}
                  </Button>
                ))}
              </div>
            ),
        )}
        {words.length > 0 && !found.length && (
          <p className='px-2 py-3 text-(--fj-ink-muted)'>No results</p>
        )}
      </div>
    </div>
  );
}
