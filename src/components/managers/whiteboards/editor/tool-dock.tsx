import type { ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Button } from 'ui';
import type { Tool } from './use-camera';

type DockTool = {
  id: Tool;
  name: string;
  key: string;
  icon: ReactNode;
};

const TOOLS: DockTool[] = [
  { id: 'select', name: 'Select', key: 'V', icon: <path d='M3 2l9 5-4 1.2L6.6 12z' /> },
  {
    id: 'hand',
    name: 'Hand',
    key: 'H',
    icon: (
      <path d='M5 8V3.5a1 1 0 012 0V7m0-4.5a1 1 0 012 0V7m0-3.5a1 1 0 012 0V8m0-2.5a1 1 0 012 0V10a4 4 0 01-4 4H8.5a4 4 0 01-3.3-1.7L3 9a1 1 0 011.6-1.2L5 8.5' />
    ),
  },
  {
    id: 'sticky',
    name: 'Sticky',
    key: 'S',
    icon: (
      <>
        <path d='M2.5 2.5h11v7l-4 4h-7z' />
        <path d='M9.5 13.5v-4h4' />
      </>
    ),
  },
  {
    id: 'shape',
    name: 'Shape',
    key: 'R',
    icon: (
      <>
        <rect x='2' y='2' width='8' height='8' />
        <circle cx='10.5' cy='10.5' r='3.5' />
      </>
    ),
  },
  { id: 'text', name: 'Text', key: 'T', icon: <path d='M3 3.5h10M8 3.5v10' /> },
  {
    id: 'elbow',
    name: 'Connector',
    key: 'X',
    icon: <path d='M2.5 13.5L13 3M8.5 3H13v4.5' />,
  },
  {
    id: 'section',
    name: 'Section',
    key: '⇧S',
    icon: (
      <>
        <rect x='2' y='4' width='12' height='9.5' />
        <path d='M2 2.5h5' />
      </>
    ),
  },
  {
    id: 'marker',
    name: 'Marker',
    key: 'M',
    icon: <path d='M10.5 2.5l3 3-7.5 7.5H3v-3z' />,
  },
];

export function ToolDock({
  tool,
  writable,
  onTool,
  children,
}: {
  /** Controls after the tools, behind their own divider: FigJam's "+". */
  children?: ReactNode;
  writable: boolean;
  tool: Tool;
  onTool: (t: Tool) => void;
}) {
  return (
    <div
      role='toolbar'
      aria-label='Tools'
      className='absolute bottom-3 left-1/2 flex h-12 -translate-x-1/2 items-center gap-1 rounded-(--fj-radius) bg-(--fj-surface) px-2 shadow-(--fj-elevation-200)'
      // The dock is chrome, not canvas: a press here must not start a pan underneath.
      onPointerDown={(e) => e.stopPropagation()}
    >
      {TOOLS.map((t, i) => {
        const active = t.id === tool || (t.id === 'shape' && tool === 'ellipse');
        // FigJam names the key in the tooltip only; the button carries the icon alone.
        const label = `${t.name} (${t.key})`;
        return (
          <span key={t.id} className='flex items-center gap-1'>
            {i === 2 && <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-line)' />}
            <Button
              title={label}
              aria-label={label}
              aria-pressed={active}
              disabled={!writable && t.id !== 'hand' && t.id !== 'select'}
              onClick={() => onTool(t.id)}
              className={cn(
                'flex size-8 items-center justify-center rounded-(--fj-radius-small) disabled:opacity-40',
                active
                  ? 'bg-(--fj-accent) text-(--fj-surface) press:bg-(--fj-accent-pressed) press:text-(--fj-surface)'
                  : 'text-(--fj-ink) hover:bg-(--fj-hover) press:bg-(--fj-line) press:text-(--fj-ink)',
              )}
            >
              <svg
                aria-hidden
                width='16'
                height='16'
                viewBox='0 0 16 16'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.3'
              >
                {t.icon}
              </svg>
            </Button>
          </span>
        );
      })}
      {children && <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-line)' />}
      {children}
    </div>
  );
}
