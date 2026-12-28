import { useCallback, useLayoutEffect, useRef } from 'react';

// Only move the strip, never the page or the photo above it.
export function revealThumbnail(active: Element | null) {
  const strip = active?.parentElement;
  if (!active || !strip) return;
  const tile = active.getBoundingClientRect();
  const bounds = strip.getBoundingClientRect();
  if (tile.left < bounds.left) strip.scrollLeft -= Math.ceil(bounds.left - tile.left);
  else if (tile.right > bounds.right) strip.scrollLeft += Math.ceil(tile.right - bounds.right);
}

export function useThumbnailStrip(selected: string | number | undefined) {
  const activeRef = useRef<HTMLDivElement>(null);
  const reveal = useCallback(() => revealThumbnail(activeRef.current), []);

  useLayoutEffect(() => {
    const active = activeRef.current;
    const strip = active?.parentElement;
    if (!active || !strip) return;
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(active);
    return () => observer.disconnect();
  }, [selected, reveal]);

  return { activeRef, reveal };
}
