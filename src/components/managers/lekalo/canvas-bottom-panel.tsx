import { Button, ChevronDownIcon, Close, GenericPopover } from 'ui';
import { useCallback, useState, useRef, type ReactNode, type PointerEvent, type Ref } from 'react';

export const touchPanel =
  ' [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_button]:min-w-11 [@media(pointer:coarse)]:[&_input:not([type=checkbox])]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11';
export const defaultCanvasPanelHeight = 42;
export const canvasToolPanelClass =
  'cad-bottom-panel cad-tool-form mb-[var(--cad-dock,3rem)] flex min-h-0 max-h-[min(50%,19rem)] shrink-0 flex-col overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor [&>form]:mx-auto [&>form]:w-full [&>form]:max-w-[48rem]';
export const canvasPanelFooterClass =
  'cad-panel-actions flex shrink-0 flex-wrap gap-2 border-t border-hairline px-2 py-1.5 md:px-3';
export const canvasPanelHeaderClass =
  'cad-panel-header relative flex shrink-0 cursor-row-resize touch-none select-none flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-hairline pb-1 [overflow-wrap:anywhere] [&>div.flex]:flex-wrap';
export const canvasPanelBodyClass =
  'cad-panel-body min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 md:px-3';

export function CanvasBottomPanel({
  id,
  label,
  header,
  back,
  closeLabel,
  resizeLabel,
  compactDetail = false,
  minHeight = 30,
  resetHeight = defaultCanvasPanelHeight,
  height,
  onHeight,
  onClose,
  onEscape = onClose,
  className = '',
  children,
}: {
  id: string;
  label: string;
  header?: ReactNode;
  back?: { label: string; onClick: () => void; ref?: Ref<HTMLButtonElement> };
  closeLabel?: string;
  resizeLabel: string;
  compactDetail?: boolean;
  minHeight?: number;
  resetHeight?: number;
  height: number;
  onHeight: (height: number) => void;
  onClose: () => void;
  onEscape?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const grip = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointerId: number;
    y: number;
    resetOnTap: boolean;
    moved: boolean;
    height: number;
    parentHeight: number;
    initial: number;
    resized: boolean;
  }>(null);
  const [resized, setResized] = useState(false);
  const compact = compactDetail && !resized && height === defaultCanvasPanelHeight;
  const min = minHeight;
  const max = 78;
  const setHeight = (next: number) => {
    setResized(true);
    onHeight(Math.round(Math.min(max, Math.max(min, next))));
  };

  function cancelResize(pointerId: number) {
    const start = drag.current;
    if (start?.pointerId !== pointerId) return;
    drag.current = null;
    setResized(start.resized);
    onHeight(start.initial);
  }

  function resize(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    const released = event.type === 'pointerup';
    const dy = start.y - event.clientY;
    if (released) drag.current = null;
    if (!start.moved && Math.abs(dy) < 4) {
      if (released && start.resetOnTap) {
        setResized(false);
        onHeight(defaultCanvasPanelHeight);
      }
      return;
    }
    // The final sample of a quick drag can arrive only on pointerup.
    start.moved = true;
    setHeight(start.height + (100 * dy) / start.parentHeight);
  }

  return (
    <section
      id={id}
      aria-label={label}
      className={
        'cad-bottom-panel cad-resizable-panel flex min-h-0 min-w-0 shrink-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor pb-[var(--cad-dock,3rem)] ' +
        className
      }
      style={{ height: height + '%' }}
      data-compact-detail={compact || undefined}
      onPointerDown={(event) => {
        // Keep the whole title draggable without putting a hit box above its controls.
        const target = event.target;
        const handle = grip.current;
        if (
          !handle ||
          !(target instanceof Element) ||
          event.button !== 0 ||
          !event.isPrimary ||
          drag.current
        )
          return;
        if (
          !handle.contains(target) &&
          (!target.closest('.cad-panel-header') ||
            target.closest('button, input, select, label, a, [role="button"]'))
        )
          return;
        const parentHeight = event.currentTarget.parentElement?.clientHeight;
        if (!parentHeight) return;
        const startHeight = compact
          ? (event.currentTarget.offsetHeight * 100) / parentHeight
          : height;
        drag.current = {
          pointerId: event.pointerId,
          y: event.clientY,
          resetOnTap: handle.contains(target) && event.pointerType !== 'mouse',
          moved: false,
          height: startHeight,
          initial: height,
          resized,
          parentHeight,
        };
        handle.setPointerCapture(event.pointerId);
        handle.focus({ preventScroll: true });
        event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) {
          cancelResize(drag.current.pointerId);
          return;
        }
        onEscape();
      }}
    >
      <div
        ref={grip}
        role='separator'
        aria-label={resizeLabel}
        aria-orientation='horizontal'
        aria-controls={id}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={height}
        aria-valuetext={height + '% of the canvas area'}
        tabIndex={0}
        data-cad-resize='horizontal'
        className='sticky top-0 z-10 h-2 shrink-0 bg-bgColor'
        onPointerMove={resize}
        onPointerUp={resize}
        onPointerCancel={(event) => cancelResize(event.pointerId)}
        onLostPointerCapture={(event) => cancelResize(event.pointerId)}
        onDoubleClick={() => {
          setResized(false);
          onHeight(resetHeight);
        }}
        onKeyDown={(event) => {
          const panel = event.currentTarget.parentElement;
          const available = panel?.parentElement?.clientHeight;
          const current =
            compact && panel && available ? (panel.offsetHeight * 100) / available : height;
          const next = {
            ArrowUp: current + 5,
            ArrowDown: current - 5,
            Home: min,
            End: max,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          setHeight(next);
        }}
      />
      {closeLabel && (
        <header className={canvasPanelHeaderClass + (back ? ' gap-x-1!' : '')}>
          {back && (
            <Button
              ref={back.ref}
              type='button'
              variant='surface'
              size='xs'
              aria-label={back.label}
              title={back.label}
              className='grid! size-[var(--panel-action)] shrink-0 place-items-center p-0!'
              onClick={back.onClick}
            >
              <ChevronDownIcon className='size-4 rotate-90' aria-hidden />
            </Button>
          )}
          {header ?? <h2 className='text-small font-semibold'>{label}</h2>}
          <Close
            type='button'
            className='cad-panel-close'
            aria-label={closeLabel}
            onClick={onClose}
          />
        </header>
      )}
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
