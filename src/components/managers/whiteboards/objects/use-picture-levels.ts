import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ThumbnailStore } from './thumbnail-store';
import { clearPictures } from '../api/media';
import type { Rect } from '../model/camera';
import { intersects, outline, type BoardObject } from '../model/objects';
import { fullImage } from '../model/image';
import { pictureLevels } from '../model/picture-levels';

const empty = new Map<string, number>();
function listen(update: () => void) {
  document.addEventListener('visibilitychange', update);
  return () => document.removeEventListener('visibilitychange', update);
}
const visible = () => !document.hidden;
export function usePicturesVisible() {
  return useSyncExternalStore(listen, visible, () => true);
}
export function usePictureLevels(
  items: BoardObject[],
  view: Rect,
  zoom: number,
  selected?: string,
) {
  const { x, y, width, height } = view;
  const shown = usePicturesVisible();
  const [previous, setLevels] = useState(empty);
  const levels = useMemo(() => {
    if (!shown || !width || !height) return empty;
    const rect = { x, y, width, height };
    const next = new Map<string, number>();
    for (const o of items) {
      if (o.kind !== 'image') continue;
      const before = previous.get(o.id);
      // The spatial index overscans to stabilise SVG nodes. Only start media
      // work for photos that actually enter the viewport.
      if (before === undefined && !intersects(o.rotation ? outline(o) : o, rect)) continue;
      let level = before ?? 128;
      // Drop obsolete detail synchronously on FIT, before mounting SVGs.
      if (level !== 128) {
        const full = fullImage(o);
        if (
          Math.max(full.width, full.height) * zoom * Math.min(window.devicePixelRatio || 1, 2) <=
          144
        )
          level = 128;
      }
      next.set(o.id, level);
    }
    if (!next.size) return empty;
    if (next.size === previous.size && Array.from(next).every(([id, n]) => previous.get(id) === n))
      return previous;
    return next;
  }, [items, previous, shown, x, y, width, height, zoom]);
  useLayoutEffect(() => {
    if (levels !== previous) setLevels(levels);
  }, [levels, previous]);

  const hasImages = levels.size > 0;
  const settle = levels.size >= 12 && !selected ? 350 : 170;
  useEffect(() => {
    if (hasImages) return;
    const timeout = window.setTimeout(clearPictures, 2400);
    return () => clearTimeout(timeout);
  }, [hasImages]);
  useEffect(() => {
    if (!hasImages) return;
    const rect = { x, y, width, height };
    const timer = window.setTimeout(() => {
      setLevels((previous) => {
        const next = pictureLevels(
          items,
          rect,
          zoom,
          window.devicePixelRatio || 1,
          selected,
          previous,
        );
        if (
          next.size === previous.size &&
          Array.from(next).every(([id, n]) => previous.get(id) === n)
        )
          return previous;
        return next;
      });
    }, settle);
    return () => clearTimeout(timer);
  }, [items, x, y, width, height, zoom, selected, hasImages, settle]);

  useEffect(() => {
    if (!shown) clearPictures();
    return clearPictures;
  }, [shown]);
  return shown ? levels : empty;
}

export function useThumbnailStore(items: BoardObject[], levels: ReadonlyMap<string, number>) {
  const [store] = useState(() => new ThumbnailStore());
  const shown = usePicturesVisible();
  useLayoutEffect(() => () => store.clear(), [store]);
  useLayoutEffect(() => {
    // iOS may suspend timers as soon as the tab loses visibility.
    if (!shown) {
      store.clear();
      return;
    }
    // Give a zoomed-in reader time to return to the overview. On an empty
    // viewport drop all retained pixels alongside the encoded thumbnails.
    const timer = window.setTimeout(
      () => {
        const keys = new Set<string>();
        for (const item of items) if (item.imageSrc && levels.has(item.id)) keys.add(item.imageSrc);
        store.prune(keys);
      },
      levels.size ? 8000 : 2400,
    );
    return () => clearTimeout(timer);
  }, [items, levels, shown, store]);
  return store;
}
