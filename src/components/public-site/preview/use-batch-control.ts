import { dragIntent, type DragIntent } from '../drag-intent';
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

export const min = 1;
export const max = 100000;
export type BatchControl = { value: number; onChange: (value: number) => void };

export function useBatchControl(
  { value, onChange }: BatchControl,
  feed?: (deltaFraction: number) => void,
) {
  const drag = useRef<{
    intent: DragIntent;
    id: number;
    x: number;
    start: number;
    width: number;
    distance: number;
  } | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return {
    role: 'spinbutton',
    tabIndex: 0,
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuenow': value,
    onKeyDown(e: KeyboardEvent) {
      const keys: Record<string, number> = {
        ArrowUp: value + 1,
        ArrowDown: value - 1,
        ArrowRight: value + 1,
        ArrowLeft: value - 1,
        PageUp: value + 10,
        PageDown: value - 10,
        Home: min,
        End: max,
      };
      if (keys[e.key] === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      onChange(clamp(keys[e.key]));
    },
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = {
        intent: dragIntent(e),
        id: e.pointerId,
        x: e.clientX,
        start: value,
        width: e.currentTarget.getBoundingClientRect().width,
        distance: 0,
      };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId || d.intent(e) !== 'drag') return;
      const delta = (e.clientX - d.x) * (feed ? -1 : 1);
      const next = clamp(d.start + Math.round(delta / 4));
      onChange(next);
      // Limit the visual travel at the same boundaries as the quantity.
      const distance = Math.min((max - d.start) * 4, Math.max((min - d.start) * 4, delta));
      feed?.((d.distance - distance) / d.width);
      d.distance = distance;
    },
    onLostPointerCapture(e: PointerEvent<HTMLElement>) {
      if (drag.current?.id !== e.pointerId) return;
      drag.current = null;
    },
  };
}
