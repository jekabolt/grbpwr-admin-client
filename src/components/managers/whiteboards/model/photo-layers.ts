import { imageKey } from './image';
import type { BoardObject } from './objects';

type Photo = { item: BoardObject; level: number };
export type Layer = {
  photos: Photo[];
  x: number;
  y: number;
  width: number;
  height: number;
  w: number;
  h: number;
};

// Only combine consecutive, ordinary photos. A shape, crop, transform or
// selection ends the run so it can still be painted and edited in z order.
export function photoLayers(
  items: BoardObject[],
  levels: Map<string, number>,
  selected: Set<string>,
  editing?: string,
) {
  const layers = new Map<string, Layer | null>();
  let remaining = 4 * 1024 * 1024;
  let photos: Photo[] = [];
  function flush() {
    if (photos.length >= 12 && remaining > 0) {
      let x = Infinity,
        y = Infinity,
        right = -Infinity,
        bottom = -Infinity,
        scale = 0;
      for (const { item: o, level } of photos) {
        x = Math.min(x, o.x);
        y = Math.min(y, o.y);
        right = Math.max(right, o.x + o.width);
        bottom = Math.max(bottom, o.y + o.height);
        scale = Math.max(scale, level / Math.max(o.width, o.height));
      }
      const width = right - x,
        height = bottom - y;
      // Bound the backing store regardless of world extents. Sparse or very
      // large runs stay as individual pictures rather than losing detail.
      const capped = Math.min(
        scale,
        2048 / Math.max(width, height),
        Math.sqrt(remaining / (width * height)),
      );
      const w = Math.floor(width * capped),
        h = Math.floor(height * capped);
      if (w > 0 && h > 0 && capped >= scale * 0.5) {
        remaining -= w * h;
        layers.set(photos[0].item.id, { photos, x, y, width, height, w, h });
        for (let i = 1; i < photos.length; i++) layers.set(photos[i].item.id, null);
      }
    }
    photos = [];
  }
  for (const item of items) {
    const level = levels.get(item.id);
    if (
      item.kind === 'image' &&
      level &&
      item.imageSrc &&
      imageKey.test(item.imageSrc) &&
      !item.rotation &&
      !item.imageTurn &&
      !item.flipX &&
      !item.flipY &&
      !item.crop &&
      !item.imageBorder &&
      item.imageShape !== 'circle' &&
      !selected.has(item.id) &&
      item.id !== editing
    ) {
      photos.push({ item, level });
    } else flush();
  }
  flush();
  return layers;
}
