import { useEffect, useState } from 'react';
import { DeskNavigation } from './desk-surface';
import { Button } from 'ui';
import './desk-tools.css';

const tools = [
  ['select', 'Select', 'V', 'M4 3l12 9-6 1-3 6z'],
  ['direct', 'Points', 'A', 'M5 14Q6 5 15 5M3 13h4v4H3zM13 3h4v4h-4z'],
  ['pen', 'Pen', 'P', 'M3 17l3-10 7-3 4 4-3 7zM3 17l6-6M11 3l7 7M10 9a1 1 0 1 0 0.1 0'],
  ['bend', 'Bend', 'B', 'M2 16Q10 -8 18 16M8 3h4v4H8z'],
  ['trace', 'Freehand', 'F', 'M2 14C8 3 12 0 7 11S12 14 18 7'],
  ['offset', 'Offset', 'O', 'M3 15L10 3M10 17L17 5'],
  ['construct', 'Construct', 'C', 'M2 6h16M2 14h16M7 2L5 18M15 2l-2 16'],
  ['measure', 'Measure', 'R', 'M2 6h16v8H2zM6 6v4M10 6v3M14 6v4'],
] as const;
export type DeskTool = (typeof tools)[number][0] | 'multi';
export function DeskTools({
  contour,
  run,
  active,
  internal = false,
  count = 0,
  locked = false,
}: {
  contour?: { notch: () => void; comb: boolean; toggle: () => void };
  run: (tool: DeskTool) => void;
  active?: DeskTool;
  internal?: boolean;
  count?: number;
  locked?: boolean;
}) {
  const [right, flip] = useState(() => sessionStorage.getItem('lekalo-tool-side') === 'right');
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        locked ||
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable=true]'))
      )
        return;
      const tool = tools.find((t) => e.code === 'Key' + t[2]);
      if (tool || e.code === 'KeyM') {
        e.preventDefault();
        e.stopImmediatePropagation();
        run(tool?.[0] ?? 'multi');
      }
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [run, locked]);
  return (
    <>
      <DeskNavigation
        multi={
          locked ? undefined : { enabled: active === 'multi', count, toggle: () => run('multi') }
        }
        flip={() => {
          sessionStorage.setItem('lekalo-tool-side', right ? 'left' : 'right');
          flip(!right);
        }}
      />
      <div
        role='toolbar'
        aria-label='Path tools'
        data-desk-tools={internal ? 'lines' : 'outline'}
        data-right={right || undefined}
      >
        {tools.map(([tool, name, key, d]) => (
          <Button
            key={tool}
            type='button'
            size='xs'
            variant={active === tool ? 'main' : 'secondary'}
            data-path-tool={tool}
            disabled={locked}
            aria-label={name}
            title={name + ' (' + key + ')'}
            aria-keyshortcuts={key}
            aria-pressed={active === tool}
            onClick={() => run(tool)}
          >
            <svg
              width='18'
              height='18'
              viewBox='0 0 20 20'
              fill='none'
              stroke='currentColor'
              strokeWidth='1.4'
              aria-hidden='true'
            >
              <path d={d} />
            </svg>
            <span>{name}</span>
          </Button>
        ))}
        {contour && (
          <>
            <Button
              type='button'
              variant='secondary'
              size='xs'
              aria-label='Draw notch'
              onClick={contour.notch}
            >
              <svg
                width='18'
                height='18'
                viewBox='0 0 20 20'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.4'
              >
                <path d='M1 12h6l3-6 3 6h6M10 15v4' />
              </svg>
              <span>Notch</span>
            </Button>
            <Button
              type='button'
              variant={contour.comb ? 'main' : 'secondary'}
              aria-pressed={contour.comb}
              size='xs'
              aria-label='Curvature'
              onClick={contour.toggle}
            >
              <svg
                width='18'
                height='18'
                viewBox='0 0 20 20'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.4'
              >
                <path d='M2 17Q6 6 18 13M4 13l-3-4m6 2-3-6m7 6-1-8m5 9 2-5' />
              </svg>
              <span>Curve</span>
            </Button>
          </>
        )}
      </div>
    </>
  );
}
