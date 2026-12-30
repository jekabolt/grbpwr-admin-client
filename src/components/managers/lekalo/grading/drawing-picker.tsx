import { useEffect, useMemo, useRef } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Button, PopoverContent } from 'ui';
import { bboxOf, pathOf } from 'lib/grade-map/geom';
import { line } from './artwork';
import type { DrawingReading } from './offset-readings';

export type DrawingChoice = {
  hits: DrawingReading[];
  x: number;
  y: number;
  gap: number;
  highlight: DrawingReading;
};

function detail(mark: DrawingReading) {
  const mm = (value: number) => Number(value.toFixed(2)) + ' mm';
  if (mark.free) {
    const shape = pathOf(mark.points, !!mark.ring);
    if (!shape) return 'Unlinked';
    return 'Unlinked · ' + (mark.ring ? 'perimeter ' : '') + mm(shape.total);
  }
  const control = mark.links.length === 1 && mark.links[0].binding;
  if (control && !control.level && control.reference.kind === 'boundary') {
    const origin = control.reference.role === 'sewing-boundary' ? 'stitching' : 'cut';
    return mm(Math.abs(control.offsetMm)) + ' from ' + origin;
  }
  return mark.stroke ? mark.stroke.label + ' · ' + mm(mark.stroke.lengthMm) : 'Linked';
}

function Outline({ mark }: { mark: DrawingReading }) {
  const box = bboxOf(mark.points);
  const width = Math.max(box.maxX - box.minX, 1);
  const height = Math.max(box.maxY - box.minY, 1);
  const pad = Math.max(width, height) * 0.1;
  return (
    <svg
      aria-hidden
      className='size-6 shrink-0'
      viewBox={[box.minX - pad, -box.maxY - pad, width + pad * 2, height + pad * 2].join(' ')}
    >
      <polyline
        points={line(mark.ring ? [...mark.points, mark.points[0]] : mark.points)}
        fill='none'
        stroke='currentColor'
        strokeWidth={1.5}
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

export function DrawingPicker({
  choice,
  labels,
  preview,
  close,
  select,
}: {
  choice: DrawingChoice;
  labels: Map<string, string>;
  preview: (mark: DrawingReading) => void;
  close: () => void;
  select: (id: string) => void;
}) {
  const { x, y, highlight, hits } = choice;
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } }),
    [x, y],
  );
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The pointer is a screen position. A moving or rotated drawing invalidates it.
    const dismiss = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-grade-drawing-picker]')) return;
      close();
    };
    window.addEventListener('resize', dismiss);
    window.addEventListener('wheel', dismiss, true);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('wheel', dismiss, true);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [close]);
  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Popover.Anchor virtualRef={anchor} />
      <PopoverContent
        data-grade-drawing-picker=''
        noTail
        side={choice.gap < 24 ? 'bottom' : x > window.innerWidth / 2 ? 'left' : 'right'}
        sideOffset={Math.max(24, choice.gap)}
        align='center'
        title='CHOOSE LINE'
        aria-label='Choose line'
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          list.current?.querySelector('button')?.focus({ preventScroll: true });
        }}
      >
        <div
          ref={list}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
            const index = buttons.findIndex((b) => b === e.target);
            buttons[
              (index + buttons.length + (e.key === 'ArrowUp' ? -1 : 1)) % buttons.length
            ]?.focus();
          }}
        >
          {hits.map((mark) => (
            <Button
              key={mark.id}
              variant='surface'
              className={
                'flex min-h-11 w-full items-center gap-3 px-2 py-1 text-left ' +
                (mark === highlight ? 'bg-pageBg text-highlightColor' : '')
              }
              onPointerEnter={(e) => {
                // Enter must choose the same line the drawing highlights.
                if (e.pointerType !== 'touch') e.currentTarget.focus({ preventScroll: true });
              }}
              onPointerDown={() => preview(mark)}
              onFocus={() => preview(mark)}
              onClick={() => select(mark.id)}
            >
              <Outline mark={mark} />
              <span className='grid min-w-0 gap-1 break-words'>
                <strong>{labels.get(mark.id) ?? mark.name}</strong>
                <span className='text-labelColor'>{detail(mark)}</span>
              </span>
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover.Root>
  );
}
