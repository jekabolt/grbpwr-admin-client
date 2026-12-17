import { type RefObject, useEffect, useState } from 'react';
import { TOP_JUMP_HOLD_MS, TOP_JUMP_ZONE, edgeScrollStep } from './drag';

/**
 * While library tiles are dragged: the scroller creeps toward the edge the pointer is near
 * (faster closer to it), and a pointer held in the top band for TOP_JUMP_HOLD_MS jumps to the
 * top, where the folders are. The bottom never jumps. Returns whether the top band is hot.
 */
export function useDragAutoScroll(
  active: boolean,
  scroller: HTMLElement | null,
  input: 'drag' | 'pointer' = 'drag',
  pointerY?: RefObject<number>,
  onScroll?: () => void,
): boolean {
  const [topHot, setTopHot] = useState(false);
  useEffect(() => {
    if (!active || !scroller) return;
    const isDoc = scroller === document.scrollingElement;
    let y = pointerY?.current ?? -1;
    let raf = 0;
    let holdSince = 0;
    let jumped = false;
    let hot = false;
    const onOver = (e: DragEvent | PointerEvent) => {
      y = e.clientY;
    };
    const tick = (now: number) => {
      if (pointerY) y = pointerY.current;
      if (y >= 0) {
        const r = isDoc ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
        const inTop = input === 'drag' && y - r.top < TOP_JUMP_ZONE;
        if (inTop !== hot) {
          hot = inTop;
          setTopHot(inTop);
        }
        if (!inTop) {
          holdSince = 0;
          jumped = false;
        } else if (!jumped) {
          if (!holdSince) holdSince = now;
          else if (now - holdSince >= TOP_JUMP_HOLD_MS) {
            jumped = true;
            scroller.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
        const step = edgeScrollStep(y, r.top, r.bottom);
        if (step && !jumped) {
          const before = scroller.scrollTop;
          scroller.scrollTop += step;
          if (scroller.scrollTop !== before) onScroll?.();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const eventName = input === 'drag' ? 'dragover' : 'pointermove';
    document.addEventListener(eventName, onOver, true);
    raf = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener(eventName, onOver, true);
      cancelAnimationFrame(raf);
      setTopHot(false);
    };
  }, [active, input, onScroll, pointerY, scroller]);
  return topHot;
}
