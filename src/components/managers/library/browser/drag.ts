import { type LibraryRef, refKey } from '../api/types';

/** The drag payload type: tiles dragged inside the library, never files from the desktop. */
export const LIBRARY_DRAG_TYPE = 'application/x-grbpwr-library-refs';

/**
 * What a drag carries: the whole selection when the grabbed tile is in it, otherwise the
 * grabbed tile alone (the selection stays as it was).
 */
export function dragRefs(grabbed: LibraryRef, selected: LibraryRef[]): LibraryRef[] {
  const key = refKey(grabbed);
  return selected.some((r) => refKey(r) === key) ? selected : [grabbed];
}

/** Edge band where a drag scrolls the page, px. */
export const EDGE_ZONE = 96;
/** Fastest scroll, at the very edge, px per frame. */
export const EDGE_MAX_SPEED = 28;
/** The top band that jumps to the top after a hold, px. */
export const TOP_JUMP_ZONE = 36;
/** Hold time in the top band before the jump, ms. */
export const TOP_JUMP_HOLD_MS = 500;

/**
 * Scroll step for a drag at `y` inside a viewport `[top, bottom]`: negative near the top,
 * positive near the bottom, 0 elsewhere; quadratic, so it is slow at the band's inner edge and
 * fast at the viewport edge.
 */
export function edgeScrollStep(
  y: number,
  top: number,
  bottom: number,
  zone = EDGE_ZONE,
  max = EDGE_MAX_SPEED,
): number {
  if (bottom - top <= 2 * zone) zone = Math.max(1, (bottom - top) / 4);
  const fromTop = y - top;
  const fromBottom = bottom - y;
  const ramp = (d: number) => {
    const t = 1 - Math.max(0, d) / zone;
    return Math.max(1, Math.round(max * t * t));
  };
  if (fromTop < zone) return -ramp(fromTop);
  if (fromBottom < zone) return ramp(fromBottom);
  return 0;
}
