import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from 'ui';
import { cn } from 'lib/utility';

type Props = {
  label: string;
  className?: string;
  value: number;
  min: number;
  max: number;
  /** Right-hand panels grow towards the left. */
  reverse?: boolean;
  /** A split is expressed as a percentage of the track. Other widths are in pixels. */
  percent?: boolean;
  onResize: (value: number) => void;
  onCollapseMin?: () => void;
  onCollapseMax?: () => void;
  onDragging?: (dragging: boolean) => void;
};

const COLLAPSE_TRAVEL = 40;

export function WorkbenchDivider({
  label,
  className,
  value,
  min,
  max,
  reverse,
  percent,
  onResize,
  onCollapseMin,
  onCollapseMax,
  onDragging,
}: Props) {
  const drag = useRef<{ id: number; x: number; start: number; scale: number } | null>(null);
  const [pending, setPending] = useState(false);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  function end() {
    drag.current = null;
    setPending(false);
    onDragging?.(false);
  }

  function cancel(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    onResize(drag.current.start);
    end();
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.id) return;
    const raw = current.start + (event.clientX - current.x) * current.scale * (reverse ? -1 : 1);
    // Keep the handle captured until release so dragging back cancels a collapse.
    const extra = COLLAPSE_TRAVEL * current.scale;
    const close = raw < min - extra ? onCollapseMin : raw > max + extra ? onCollapseMax : undefined;
    if (event.type === 'pointerup') {
      end();
      onResize(close ? current.start : clamp(raw));
      close?.();
    } else {
      setPending(Boolean(close));
      onResize(clamp(raw));
    }
  }

  return (
    <Button
      type='button'
      variant='default'
      role='separator'
      aria-label={label}
      aria-orientation='vertical'
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={Math.round(value) + (percent ? '%' : ' px')}
      title={label}
      className={cn(
        'group z-10 w-px shrink-0 touch-none cursor-col-resize select-none bg-borderColor before:absolute before:inset-y-0 before:-inset-x-2 hover:bg-textColor focus-visible:bg-textColor',
        // Keep the wide touch target away from the top toolbar and bottom dock.
        '[@media(pointer:coarse)]:before:inset-y-1/3 [@media(pointer:coarse)]:before:-inset-x-5.5',
        pending && 'bg-textColor',
        className,
      )}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        const width = event.currentTarget.parentElement!.clientWidth;
        drag.current = {
          id: event.pointerId,
          start: value,
          x: event.clientX,
          scale: percent ? 100 / Math.max(1, width) : 1,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        onDragging?.(true);
      }}
      onPointerMove={move}
      onPointerUp={move}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        const step = (reverse ? -1 : 1) * (percent ? 2 : 24);
        const next =
          event.key === 'ArrowLeft'
            ? value - step
            : event.key === 'ArrowRight'
              ? value + step
              : event.key === 'Home'
                ? min
                : event.key === 'End'
                  ? max
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        onResize(clamp(next));
      }}
    >
      <span
        className={cn(
          'pointer-events-none absolute top-1/2 left-1/2 h-10 w-0.5 -translate-1/2 bg-labelColor group-hover:bg-textColor',
          pending && 'h-16 w-1 bg-textColor',
        )}
      />
    </Button>
  );
}
