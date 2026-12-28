import { useEffect, useRef, type PointerEvent, type MouseEvent } from 'react';

import type { StampChoice } from '../model/stamps';

type DragTool = 'sticky' | 'marker' | 'highlighter' | { stamp: StampChoice };
type Press = PointerEvent<HTMLButtonElement>;
type DragState = { id: number; tool: DragTool; startX: number; startY: number; moved: boolean };

export function useDockDrag(
  move: (tool: DragTool, event: Press, drop: boolean) => void,
  cancel: () => void,
) {
  const press = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const onCancel = useRef(cancel);
  onCancel.current = cancel;
  function abort() {
    if (!press.current) return;
    if (press.current.moved) onCancel.current();
    press.current = null;
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') abort();
    }
    window.addEventListener('keydown', key);
    window.addEventListener('blur', abort);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', abort);
    };
  }, []);
  const bind = (tool: DragTool) => ({
    'data-dock-drag': '',
    onPointerDown(e: Press) {
      if (!e.isPrimary || e.button !== 0) return;
      suppressClick.current = false;
      press.current = { id: e.pointerId, tool, startX: e.clientX, startY: e.clientY, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: Press, browsedStamp?: StampChoice) {
      const p = press.current;
      if (!p || p.id !== e.pointerId) return;
      if (!p.moved && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 6) return;
      if (browsedStamp && typeof p.tool === 'object') p.tool = { stamp: browsedStamp };
      p.moved = true;
      suppressClick.current = true;
      move(p.tool, e, false);
    },
    onPointerUp(e: Press) {
      const p = press.current;
      if (!p || p.id !== e.pointerId) return;
      press.current = null;
      if (p.moved) move(p.tool, e, true);
    },
    onPointerCancel: abort,
    onLostPointerCapture: abort,
    onClickCapture(e: MouseEvent<HTMLButtonElement>) {
      if (suppressClick.current && e.detail !== 0) {
        e.stopPropagation();
        e.preventDefault();
      }
      suppressClick.current = false;
    },
  });
  return { bind, abort };
}
export type DockDrag = ReturnType<typeof useDockDrag>['bind'];

export function StickyStack({ paper }: { paper: string }) {
  return (
    <svg
      aria-hidden
      className='dock-paper'
      width='48'
      height='48'
      viewBox='0 0 48 48'
      fill='var(--color-textColor)'
    >
      <path d='M0 6h42v42H0z' />
      <g className='dock-sheet'>
        <path d='M6 0h42v42H6z' fill={paper} />
        <path d='M6 0h42v9H6z' opacity='.12' />
        <path d='M48 42H37l11-11Z' fill='var(--color-bgColor)' />
        <path d='M37 42V31h11Z' opacity='.32' />
      </g>
    </svg>
  );
}

export function PenTip({ ink, wide }: { ink: string; wide: boolean }) {
  return (
    <svg
      aria-hidden
      className='dock-pen'
      width='24'
      height='54'
      viewBox='0 0 24 54'
      fill='var(--color-textColor)'
    >
      <g className='dock-nib'>
        <path d={wide ? 'M2 80V20l3-7h14l3 7v60Z' : 'M4 80V20l4-7h8l4 7v60Z'} />
        <path d={wide ? 'M5 14V5l14-4v13Z' : 'M8 14V5l8-4v13Z'} fill={ink} />
        <path d='M2 22h20v3H2zM2 27h20v1H2z' fill='var(--color-bgColor)' />
      </g>
    </svg>
  );
}
