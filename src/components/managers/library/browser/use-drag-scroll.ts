import { useEffect, useState } from 'react';
import { TOP_JUMP_HOLD_MS, TOP_JUMP_ZONE, edgeScrollStep } from './drag';

/**
 * While library tiles are dragged: the scroller creeps toward the edge the pointer is near
 * (faster closer to it), and a pointer held in the top band for TOP_JUMP_HOLD_MS jumps to the
 * top, where the folders are. The bottom never jumps. Returns whether the top band is hot.
 */
export function useDragAutoScroll(active: boolean, scroller: HTMLElement | null): boolean {
  const [topHot, setTopHot] = useState(false);
  useEffect(() => {
    if (!active || !scroller) return;
    const isDoc = scroller === document.scrollingElement;
    let y = -1;
    let raf = 0;
    let holdSince = 0;
    let jumped = false;
    let hot = false;
    const onOver = (e: DragEvent) => {
      y = e.clientY;
    };
    const tick = (now: number) => {
      if (y >= 0) {
        const r = isDoc ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
        const inTop = y - r.top < TOP_JUMP_ZONE;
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
        if (step && !jumped) scroller.scrollTop += step;
      }
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener('dragover', onOver, true);
    raf = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('dragover', onOver, true);
      cancelAnimationFrame(raf);
      setTopHot(false);
    };
  }, [active, scroller]);
  return topHot;
}
