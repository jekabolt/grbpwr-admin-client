import { useEffect, type RefObject } from 'react';
import type { DragIntent } from './drag-intent';

// Only the pointer-down hit test knows which part of the drawing was grabbed.
// Guard the first touchmove on WebGL and SVG (WebKit may ignore touch-action
// on an inner SVG group). Leave taps, background swipes and pinches native.
export function useCanvasGrab(
  canvas: RefObject<HTMLCanvasElement | SVGSVGElement | null>,
  drag: RefObject<{ intent: DragIntent } | null | undefined>,
) {
  useEffect(() => {
    const node: GlobalEventHandlers | null = canvas.current;
    if (!node) return;
    function protectGrab(event: TouchEvent) {
      if (event.cancelable && event.touches.length === 1 && drag.current?.intent.direct) {
        event.preventDefault();
      }
    }
    node.addEventListener('touchmove', protectGrab, { passive: false });
    return () => node.removeEventListener('touchmove', protectGrab);
  }, [canvas, drag]);
}
