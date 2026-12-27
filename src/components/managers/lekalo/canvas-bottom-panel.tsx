import { Button, ChevronDownIcon, GenericPopover } from 'ui';
import { useCallback, useState, useRef, type ReactNode } from 'react';

export const touchPanel =
  ' [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_button]:min-w-11 [@media(pointer:coarse)]:[&_input:not([type=checkbox])]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11';
export const defaultCanvasPanelHeight = 42;
export const canvasPanelHeaderClass =
  'flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 pb-2 [&>div.flex]:flex-wrap';
export const canvasPanelBodyClass =
  'min-h-0 [@media(pointer:coarse)]:min-h-20 flex-1 overflow-y-auto overscroll-contain px-4 py-3';

export function CanvasBottomPanel({
  id,
  label,
  resizeLabel,
  height,
  onHeight,
  onClose,
  className = '',
  children,
}: {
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
      className={
        'flex min-h-0 min-w-0 shrink-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor pb-[var(--cad-dock,3rem)] ' +
        className +
        touchPanel
      }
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
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={() => setHeight(defaultCanvasPanelHeight)}
        onKeyDown={(event) => {
          const next = {
            ArrowUp: height + 5,
            ArrowDown: height - 5,
            Home: min,
            End: max,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          setHeight(next);
        }}
      >
        <span
          className='h-[3px] w-8 border-y border-borderColor group-hover:border-textColor group-focus-visible:border-textColor'
          aria-hidden
        />
      </div>
      {children}
    </section>
  );
}

export const canvasCommandClass =
  'flex h-7 shrink-0 items-center justify-center whitespace-nowrap px-2 text-control! font-normal uppercase leading-4 hover:bg-pageBg';

const divider = <span aria-hidden className='h-4 w-px shrink-0 bg-hairline' />;

// Follow the sheet width, including when a split pane is resized without a window resize.
export function CanvasSelectionBar({
  name,
  label,
  settings,
  status,
  children,
  otherActions,
  menuActions,
  trailing,
}: {
  name: string;
  label: string;
  settings?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
  otherActions: ReactNode;
  menuActions: ReactNode;
  trailing?: ReactNode;
}) {
  const [compact, setCompact] = useState(true);
  const [open, setOpen] = useState(false);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 480));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={measure} className='pointer-events-none flex w-full min-w-0 justify-center'>
      <div
        role='toolbar'
        aria-label={label}
        className='ui-command-strip pointer-events-auto relative flex max-w-full items-center border border-borderColor bg-bgColor [&_button]:h-7'
      >
        <GenericPopover
          noTail
          anchorToToolbar
          className={
            settings
              ? 'max-w-[calc(100vw-1rem)]'
              : 'w-max! max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:p-1!'
          }
          open={open}
          onOpenChange={setOpen}
          triggerProps={{ asChild: true }}
          openElement={
            <Button
              type='button'
              size='xs'
              variant='default'
              title={name}
              aria-label={name + ' actions'}
              disabled={!compact && !menuActions && !settings}
              className={canvasCommandClass + ' max-w-36 shrink! gap-1'}
            >
              <span className='truncate'>{name}</span>
              <ChevronDownIcon width={12} height={12} aria-hidden className='shrink-0' />
            </Button>
          }
          contentProps={{
            side: 'top',
            sideOffset: 4,
            align: 'center',
            'aria-label': name + ' actions',
          }}
        >
          {settings}
          <div
            className='grid [&_button]:min-h-8 [&_button]:w-full [&_button]:justify-start [&_button]:px-2! [&_button]:text-left'
            onClick={(event) => {
              if ((event.target as Element).closest('button:enabled')) setOpen(false);
            }}
          >
            {compact && otherActions}
            {menuActions}
          </div>
        </GenericPopover>
        {status}
        {divider}
        {children}
        {!compact && otherActions}
        {trailing && (
          <>
            {divider}
            {trailing}
          </>
        )}
      </div>
    </div>
  );
}
