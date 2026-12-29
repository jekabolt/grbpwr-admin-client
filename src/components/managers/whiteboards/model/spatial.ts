import type { Rect } from './camera';
import { intersects, outline, type BoardObject } from './objects';

const cell = 512;
const span = (r: Rect) => {
  const x = Math.floor(r.x / cell),
    y = Math.floor(r.y / cell);
  const right = Math.floor((r.x + r.width) / cell),
    bottom = Math.floor((r.y + r.height) / cell);
  const safe =
    Number.isSafeInteger(x) &&
    Number.isSafeInteger(y) &&
    Number.isSafeInteger(right) &&
    Number.isSafeInteger(bottom);
  return { x, y, right, bottom, count: safe ? (right - x + 1) * (bottom - y + 1) : Infinity };
};

// A large section can cover thousands of cells. Store it just once. At FIT
// scanning the compact bounds array is cheaper than enumerating empty space.
export function spatialIndex(items: BoardObject[]) {
  const boxes = items.map(outline);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const cells = new Map<string, number[]>();
  const large: number[] = [];
  const byId = new Map<string, number>();
  const indexed = items.length >= 128;
  if (indexed)
    boxes.forEach((box, i) => {
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
      byId.set(items[i].id, i);
      const s = span(box);
      if (s.count > 16) {
        large.push(i);
        return;
      }
      for (let x = s.x; x <= s.right; x++)
        for (let y = s.y; y <= s.bottom; y++) {
          const key = x + ',' + y;
          const bucket = cells.get(key);
          if (bucket) bucket.push(i);
          else cells.set(key, [i]);
        }
    });
  return (area: Rect, editing?: string | null) => {
    if (
      indexed &&
      area.x <= left &&
      area.y <= top &&
      area.x + area.width >= right &&
      area.y + area.height >= bottom
    )
      return items;
    const s = span(area);
    if (!indexed || s.count > items.length)
      return items.filter((o, i) => o.id === editing || intersects(boxes[i], area));
    const hits = new Set<number>();
    const add = (i: number) => {
      if (intersects(boxes[i], area)) hits.add(i);
    };
    large.forEach(add);
    for (let x = s.x; x <= s.right; x++)
      for (let y = s.y; y <= s.bottom; y++) cells.get(x + ',' + y)?.forEach(add);
    const active = editing ? byId.get(editing) : undefined;
    if (active !== undefined) hits.add(active);
    // Keep document paint order, including nested sections and overlapping hits.
    return Array.from(hits)
      .sort((a, b) => a - b)
      .map((i) => items[i]);
  };
}

// Quantise the edges independently. A camera move inside the same window
// reuses the already mounted SVG subtree, including decoded images.
export function cacheWindow(view: Rect, zoom: number) {
  const step = 128 / 2 ** Math.floor(Math.log2(zoom));
  const x = Math.floor(view.x / step) * step,
    y = Math.floor(view.y / step) * step;
  return {
    x,
    y,
    width: Math.ceil((view.x + view.width) / step) * step - x,
    height: Math.ceil((view.y + view.height) / step) * step - y,
  };
}
