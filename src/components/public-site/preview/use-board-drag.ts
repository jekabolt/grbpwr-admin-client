import { dragIntent, type DragIntent } from '../drag-intent';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type Point = { x: number; y: number };
type Drag = Point & { intent: DragIntent; pointer: number; place: (x: number, y: number) => Point };

// Measure the rotated corners once per gesture. Store the result in board
// units so the layout follows the board when the viewport changes.
function placement(node: HTMLElement) {
  const board = node.parentElement!.getBoundingClientRect();
  const item = node.getBoundingClientRect();
  // Take over the live position, even halfway through a collaborator's drag.
  const [x, y = 0] = getComputedStyle(node).translate.split(' ').map(parseFloat);
  const edge = Math.min(board.width * 0.035, 36);
  const vertical = Math.min(edge, item.height / 4);
  const left = board.left - edge - item.left;
  const right = board.right + edge - item.right;
  const top = board.top - vertical - item.top;
  const bottom = board.bottom + vertical - item.bottom;
  return (dx: number, dy: number) => ({
    x: (100 * (x + Math.max(left, Math.min(right, dx)))) / board.width,
    y: (100 * (y + Math.max(top, Math.min(bottom, dy)))) / board.height,
  });
}

export function useBoardDrag(select: (index: number) => void) {
  const [offsets, setOffsets] = useState<Record<number, Point>>({});
  const drag = useRef<Drag | null>(null);
  function shift(index: number, point: Point) {
    setOffsets((prev) => ({ ...prev, [index]: point }));
  }
  function lift(e: PointerEvent<HTMLElement>, index: number) {
    if (e.button !== 0 || !e.isPrimary || drag.current) return;
    const node = e.currentTarget;
    const place = placement(node);
    if (e.pointerType !== 'touch') {
      shift(index, place(0, 0));
      select(index);
    }
    node.setPointerCapture(e.pointerId);
    drag.current = {
      intent: dragIntent(e, true),
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      place,
    };
  }
  function move(e: PointerEvent, index: number) {
    const d = drag.current;
    if (d?.pointer !== e.pointerId || d.intent(e) !== 'drag') return;
    select(index);
    shift(index, d.place(e.clientX - d.x, e.clientY - d.y));
  }
  function nudge(e: KeyboardEvent<HTMLElement>, index: number) {
    const positions: Record<string, [number, number]> = {
      ArrowLeft: [-8, 0],
      ArrowRight: [8, 0],
      ArrowUp: [0, -8],
      ArrowDown: [0, 8],
      Home: [0, 0],
    };
    const point = positions[e.key];
    if (!point) return;
    e.preventDefault();
    select(index);
    shift(index, e.key === 'Home' ? { x: 0, y: 0 } : placement(e.currentTarget)(...point));
  }

  function release(event: PointerEvent<HTMLElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }
  return (index: number) => {
    const point = offsets[index];
    return {
      style: {
        translate: point ? point.x + 'cqw ' + point.y + 'cqh' : '0px',
        animation: point ? 'none' : undefined,
      },
      onPointerDown: (event: PointerEvent<HTMLElement>) => lift(event, index),
      onPointerMove: (event: PointerEvent<HTMLElement>) => move(event, index),
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (d?.pointer === event.pointerId && d.intent(event) === 'pending') select(index);
        release(event);
      },
      onPointerCancel: release,
      onLostPointerCapture: release,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => nudge(event, index),
    };
  };
}
