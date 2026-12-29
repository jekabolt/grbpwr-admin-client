import { useEffect, useState } from 'react';
import { Button } from 'ui';
import './desk-tools.css';

const tools = [
  ['direct', 'Direct select', 'A', 'M4 3l12 9-6 1-3 6z'],
  ['pen', 'Pen', 'P', 'M3 17l3-10 7-3 4 4-3 7zM3 17l6-6M11 3l7 7M10 9a1 1 0 1 0 0.1 0'],
  ['bend', 'Bend', 'B', 'M2 16Q10 -8 18 16M8 3h4v4H8z'],
  ['trace', 'Freehand', 'F', 'M2 14C8 3 12 0 7 11S12 14 18 7'],
  ['multi', 'Multi', 'M', 'M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5M7 10h6M10 7v6'],
] as const;
export type DeskTool = (typeof tools)[number][0];
export function DeskTools({
  run,
  active,
  internal = false,
  count = 0,
}: {
  run: (tool: DeskTool) => void;
  active?: DeskTool;
  internal?: boolean;
  count?: number;
}) {
  const [right, flip] = useState(() => sessionStorage.getItem('lekalo-tool-side') === 'right');
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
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
      if (tool) {
        e.preventDefault();
        e.stopImmediatePropagation();
        run(tool[0]);
      }
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [run]);
  return (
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
          <span>
            {tool === 'direct' ? 'Nodes' : tool === 'multi' && count ? 'Multi ' + count : name}
          </span>
        </Button>
      ))}
      <Button
        type='button'
        size='xs'
        variant='secondary'
        aria-label='Switch toolbar side'
        onClick={() => {
          sessionStorage.setItem('lekalo-tool-side', right ? 'left' : 'right');
          flip(!right);
        }}
      >
        ⇄
      </Button>
    </div>
  );
}
