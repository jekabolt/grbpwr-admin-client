import { useRef, type ReactNode } from 'react';

export const touchPanel = ' [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_button]:min-w-11 [@media(pointer:coarse)]:[&_input:not([type=checkbox])]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11';
export const defaultCanvasPanelHeight = 42;
export const canvasPanelHeaderClass = 'flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 pb-2 [&>div.flex]:flex-wrap';
export const canvasPanelBodyClass = 'min-h-0 [@media(pointer:coarse)]:min-h-20 flex-1 overflow-y-auto overscroll-contain px-4 py-3';

export function CanvasBottomPanel({ id, label, resizeLabel, height, onHeight, onClose, className = '', children }: {
  id: string;
  label: string;
  resizeLabel: string;
  height: number;
  onHeight: (height: number) => void;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ pointerId: number; y: number; height: number; parentHeight: number }>(null);
  const min = 30;
  const max = 78;
  const setHeight = (next: number) => onHeight(Math.round(Math.min(max, Math.max(min, next))));

  return (
    <section
      ref={panel}
      id={id}
      aria-label={label}
      className={'flex min-h-0 min-w-0 shrink-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor pb-[var(--cad-dock,3rem)] ' + className + touchPanel}
      style={{ height: height + '%' }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) {
          setHeight(drag.current.height);
          drag.current = null;
          return;
        }
        onClose();
      }}
    >
      <div
        role='separator'
        aria-label={resizeLabel}
        aria-orientation='horizontal'
        aria-controls={id}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={height}
        aria-valuetext={height + '% of the canvas area'}
        tabIndex={0}
        className='group flex h-5 [@media(pointer:coarse)]:h-11 shrink-0 cursor-row-resize touch-none items-center justify-center outline-none'
        onPointerDown={(event) => {
          const parentHeight = panel.current?.parentElement?.clientHeight;
          if (!parentHeight || event.button !== 0 || drag.current) return;
          drag.current = { pointerId: event.pointerId, y: event.clientY, height, parentHeight };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.pointerId !== event.pointerId) return;
          if (event.buttons === 0) {
            drag.current = null;
            return;
          }
          setHeight(start.height + (100 * (start.y - event.clientY)) / start.parentHeight);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={() => setHeight(defaultCanvasPanelHeight)}
        onKeyDown={(event) => {
          const next = {
            ArrowUp: height + 5, ArrowDown: height - 5, Home: min, End: max,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          setHeight(next);
        }}
      >
        <span className='h-[3px] w-8 border-y border-borderColor group-hover:border-textColor group-focus-visible:border-textColor' aria-hidden />
      </div>
      {children}
    </section>
  );
}
