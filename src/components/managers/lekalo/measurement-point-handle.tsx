import { handleInsets, targetSize } from './measurement-target';
import { useRef } from 'react';
import type { ShirtPoint } from './fixture';

export function MeasurementPointHandle({
  point,
  neighbours,
  unit,
  label,
  onMove,
  draftIndex,
}: {
  point: ShirtPoint;
  neighbours?: readonly ShirtPoint[];
  unit: number;
  label: string;
  onMove: (point: ShirtPoint | undefined, commit: boolean) => void;
  draftIndex?: number;
}) {
  const drag = useRef<{
    pointerId: number;
    inverse: DOMMatrix;
    start: DOMPoint;
    clientX: number;
    clientY: number;
    point: ShirtPoint;
    moved: boolean;
  }>(undefined);

  function destination(gesture: NonNullable<typeof drag.current>, x: number, y: number) {
    const end = new DOMPoint(x, y).matrixTransform(gesture.inverse);
    return {
      x: gesture.point.x + end.x - gesture.start.x,
      y: gesture.point.y + gesture.start.y - end.y,
    };
  }

  // During creation the next tap must still be able to place a point nearby.
  const size = (neighbours ? targetSize() : 20) * unit;
  const [bottom, right, top, left] = handleInsets(size, point, neighbours ?? []);
  function cancel(id: number) {
    if (drag.current?.pointerId !== id) return;
    if (drag.current.moved) onMove(undefined, false);
    drag.current = undefined;
  }

  return (
    <g
      data-measure-point-handle=''
      data-measure-draft-index={draftIndex}
      transform={`translate(${point.x} ${-point.y})`}
      role='button'
      aria-label={label}
      aria-keyshortcuts='ArrowUp ArrowDown ArrowLeft ArrowRight'
      tabIndex={0}
      className='group/measure-handle touch-none cursor-grab outline-none active:cursor-grabbing'
      onPointerDown={(event) => {
        event.stopPropagation();
        if (drag.current || event.button !== 0 || !event.isPrimary) return;
        const matrix = event.currentTarget.getScreenCTM();
        if (!matrix) return;
        const inverse = matrix.inverse();
        drag.current = {
          pointerId: event.pointerId, inverse, point, moved: false,
          clientX: event.clientX, clientY: event.clientY,
          start: new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const gesture = drag.current;
        if (!gesture || gesture.pointerId !== event.pointerId) return;
        event.stopPropagation();
        if (!gesture.moved && Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) < 4) return;
        gesture.moved = true;
        onMove(destination(gesture, event.clientX, event.clientY), false);
      }}
      onPointerUp={(event) => {
        const gesture = drag.current;
        if (!gesture || gesture.pointerId !== event.pointerId) return;
        event.stopPropagation();
        drag.current = undefined;
        if (gesture.moved)
          onMove(destination(gesture, event.clientX, event.clientY), true);
      }}
      onLostPointerCapture={(e) => cancel(e.pointerId)}
      onPointerCancel={(e) => cancel(e.pointerId)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 2;
        const directions: Record<string, ShirtPoint> = {
          ArrowRight: { x: step, y: 0 }, ArrowLeft: { x: -step, y: 0 },
          ArrowUp: { x: 0, y: step }, ArrowDown: { x: 0, y: -step },
        };
        const delta = directions[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        onMove({ x: point.x + delta.x, y: point.y + delta.y }, true);
      }}
    >
      <title>{label} · Drag or use arrow keys</title>
      <rect x={left - size / 2} y={top - size / 2}
        width={size - left - right} height={size - top - bottom} fill='transparent' pointerEvents='all' />
      <rect
        x={-5 * unit} y={-5 * unit} width={10 * unit} height={10 * unit}
        fill='var(--color-bgColor)'
        stroke='var(--color-highlightColor)'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        className='pointer-events-none group-hover/measure-handle:fill-highlightColor group-focus-visible/measure-handle:stroke-[3]'
      />
    </g>
  );
}
