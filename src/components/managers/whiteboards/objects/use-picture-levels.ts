import { useEffect, useState } from 'react';
import { clearPictures } from '../api/media';
import type { Rect } from '../model/camera';
import type { BoardObject } from '../model/objects';
import { pictureLevels } from '../model/picture-levels';

export function usePictureLevels(
  items: BoardObject[],
  view: Rect,
  zoom: number,
  selected?: string,
) {
  const { x, y, width, height } = view;
  const [levels, setLevels] = useState(() =>
    pictureLevels(items, view, zoom, window.devicePixelRatio || 1, selected, new Map()),
  );
  useEffect(() => {
    if (!items.some((o) => o.kind === 'image')) {
      setLevels((previous) => (previous.size ? new Map() : previous));
      return;
    }
    const timer = setTimeout(() => {
      setLevels((previous) => {
        const next = pictureLevels(
          items,
          { x, y, width, height },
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
    }, 170);
    return () => clearTimeout(timer);
  }, [items, x, y, width, height, zoom, selected]);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) clearPictures();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      clearPictures();
    };
  }, []);
  return levels;
}
