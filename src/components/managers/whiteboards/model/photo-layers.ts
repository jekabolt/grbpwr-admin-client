import { imageKey } from './image';
import type { BoardObject } from './objects';

export type Photo = { item: BoardObject; level: number };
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
  const budget = 4 * 1024 * 1024;
  let remaining = budget;
  const dense = levels.size >= 48;
  let surfaces = 0;
  let photos: Photo[] = [];
  function flush() {
    const overview = dense && photos.every((p) => p.level === 128);
    // When the camera settles, short rows of upgraded photos should stay
    // on one canvas instead of remounting an SVG image per tile.
    const medium =
      levels.size >= 12 &&
      photos.some((p) => p.level === 512) &&
      photos.every((p) => p.level <= 512);
    if (photos.length >= (medium ? 2 : overview ? 4 : 12) && remaining > 0 && surfaces < 96) {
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
      // A run of ten photos between two shapes should get its share of
      // the surface budget even when hundreds of other runs follow it.
      const share =
        overview || medium
          ? Math.min(remaining, (budget * photos.length) / levels.size)
          : remaining;
      const capped = Math.min(
        scale,
        2048 / Math.max(width, height),
        Math.sqrt(share / (width * height)),
      );
      const w = Math.floor(width * capped),
        h = Math.floor(height * capped);
      if (w > 0 && h > 0 && capped >= scale * (overview ? 0.25 : medium ? 0.3 : 0.5)) {
        remaining -= w * h;
        surfaces++;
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

// Keep paint order only within connected sets of touching pixels. Include
// the antialiased boundary when adjacent world coordinates round to one pixel.
export function photoStacks(layer: Layer): Photo[][] {
  const pad = Math.max(layer.width / layer.w, layer.height / layer.h);
  const items = layer.photos;
  const parent = items.map((_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const sorted = parent.slice().sort((i, j) => items[i].item.x - items[j].item.x);
  for (let i = 0; i < sorted.length; i++) {
    const index = sorted[i];
    const a = items[index].item;
    for (let j = i + 1; j < sorted.length; j++) {
      const other = sorted[j];
      const b = items[other].item;
      if (b.x >= a.x + a.width + pad) break;
      if (b.y < a.y + a.height + pad && a.y < b.y + b.height + pad) {
        parent[root(other)] = root(index);
      }
    }
  }
  const stacks = new Map<number, Photo[]>();
  items.forEach((photo, i) => {
    const id = root(i);
    const stack = stacks.get(id);
    if (stack) stack.push(photo);
    else stacks.set(id, [photo]);
  });
  return Array.from(stacks.values());
}
