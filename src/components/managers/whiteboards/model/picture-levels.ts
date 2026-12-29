import { fullImage, imageKey } from './image';
import type { Rect } from './camera';
import { intersects, outline, type BoardObject } from './objects';

export function pictureLevel(pixels: number, previous?: number) {
  // Separate upgrade and downgrade thresholds to avoid oscillation during a pinch.
  if (pixels <= (previous === 128 ? 168 : 144)) return 128;
  if (pixels <= (previous === 512 ? 592 : previous === 1024 || previous === 0 ? 448 : 512))
    return 512;
  if (pixels <= (previous === 0 ? 896 : 1152)) return 1024;
  return 0;
}

// Bound simultaneous detail by estimated decoded pixels. A crop uses the
// size of the full photo, not just its window. Prefer the selected and
// uppermost pictures when many objects are stacked on top of each other.
export function pictureLevels(
  items: BoardObject[],
  view: Rect,
  zoom: number,
  dpr: number,
  selected: string | undefined,
  previous: ReadonlyMap<string, number>,
) {
  const next = new Map<string, number>();
  // Keep an already visible edge stable when a pinch moves it a few
  // pixels out of view. Never start a new high-res request in that margin.
  const pad = 12 / zoom;
  const near = {
    x: view.x - pad,
    y: view.y - pad,
    width: view.width + 2 * pad,
    height: view.height + 2 * pad,
  };
  const images = items.filter((o) => {
    if (o.kind !== 'image') return false;
    const keep = previous.has(o.id) && previous.get(o.id) !== 128;
    return intersects(o.rotation ? outline(o) : o, keep ? near : view);
  });
  let remaining = 10 * 1024 * 1024;
  // One decode per immutable source and rendition. Canvas backing stores
  // have their own pixel budget, independent of how many cells share a key.
  const charged = new Map<string, Set<number>>();
  const visit = (o: BoardObject) => {
    const full = fullImage(o);
    const pixels = Math.max(full.width, full.height) * zoom * Math.min(dpr, 2);
    let level = pictureLevel(pixels, previous.get(o.id));
    const key = o.imageSrc && imageKey.test(o.imageSrc) ? o.imageSrc : undefined;
    const paid = key ? charged.get(key) : undefined;
    while (level !== 128 && !paid?.has(level)) {
      const cost = (level || 1600) ** 2;
      if (remaining >= cost) {
        remaining -= cost;
        if (key) {
          if (paid) paid.add(level);
          else charged.set(key, new Set([level]));
        }
        break;
      }
      level = level === 0 ? 1024 : level === 1024 ? 512 : 128;
    }
    next.set(o.id, level);
  };
  const active = selected && images.find((o) => o.id === selected);
  if (active) visit(active);
  for (let i = images.length - 1; i >= 0; i--) if (images[i] !== active) visit(images[i]);
  return next;
}
