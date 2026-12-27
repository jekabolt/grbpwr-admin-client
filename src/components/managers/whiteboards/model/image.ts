import type { Rect } from './camera';

// FigJam's image crop is non-destructive: the board keeps the whole picture and a window onto it.
// The object's own rect is the window ("box"); `crop` says which part of the oriented picture
// (after quarter turns and flips) the window shows, in fractions of that picture. Everything here
// works in world units on two rects: the box and the full picture laid out behind it.

export type Crop = Rect;
export type ImageFields = Rect & {
  crop?: Crop;
  imageTurn?: number;
  flipX?: boolean;
  flipY?: boolean;
};

const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 };
const MIN = 16;

export const ratios = {
  Original: 0,
  Custom: -1,
  Square: 1,
  Circle: 1,
  Landscape: 4 / 3,
  Portrait: 3 / 4,
  Wide: 16 / 9,
} as const;
export type Ratio = keyof typeof ratios;

/** Where the whole oriented picture lies on the board behind the box. */
export function fullImage(item: ImageFields): Rect {
  const crop = item.crop ?? WHOLE;
  const width = item.width / crop.width;
  const height = item.height / crop.height;
  return { x: item.x - crop.x * width, y: item.y - crop.y * height, width, height };
}

/** The object patch for a box over a picture laid out at `full`. */
export function cropTo(box: Rect, full: Rect) {
  return {
    ...box,
    crop: {
      x: (box.x - full.x) / full.width,
      y: (box.y - full.y) / full.height,
      width: box.width / full.width,
      height: box.height / full.height,
    },
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export type Handle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

// Leave room in the centre to pan even when the frame is smaller than three targets.
// Grow the corners outwards and narrow only the strip between them.
export function cropTarget(box: Rect, handle: Handle, zoom: number): Rect {
  const size = 44 / zoom;
  function axis(origin: number, length: number, low: string, high: string) {
    const inset = Math.min(size / 2, length / 4);
    if (handle.includes(low)) return [origin + inset - size, size];
    if (handle.includes(high)) return [origin + length - inset, size];
    const span = Math.min(size, length / 2);
    return [origin + (length - span) / 2, span];
  }
  const [x, width] = axis(box.x, box.width, 'w', 'e');
  const [y, height] = axis(box.y, box.height, 'n', 's');
  return { x, y, width, height };
}

/** Drags one edge or corner of the box; the box never leaves the picture. */
export function resizeCrop(box: Rect, full: Rect, handle: Handle, dx: number, dy: number): Rect {
  let { x, y } = box;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  if (handle.includes('w')) x = clamp(x + dx, full.x, right - MIN);
  if (handle.includes('e')) right = clamp(right + dx, x + MIN, full.x + full.width);
  if (handle.includes('n')) y = clamp(y + dy, full.y, bottom - MIN);
  if (handle.includes('s')) bottom = clamp(bottom + dy, y + MIN, full.y + full.height);
  return { x, y, width: right - x, height: bottom - y };
}

/** Slides the picture behind a fixed box, so the box always stays covered. */
export function panImage(box: Rect, full: Rect, dx: number, dy: number): Rect {
  return {
    ...full,
    x: clamp(full.x + dx, box.x + box.width - full.width, box.x),
    y: clamp(full.y + dy, box.y + box.height - full.height, box.y),
  };
}

/** The picture's size as a multiple of the smallest size that still covers the box. */
export function imageZoom(box: Rect, full: Rect) {
  return full.width / Math.max(box.width, (box.height * full.width) / full.height);
}

/** Rescales the picture about the box centre, keeping the point under it in place. */
export function zoomImage(box: Rect, full: Rect, zoom: number): Rect {
  const aspect = full.width / full.height;
  const width = Math.max(1, zoom) * Math.max(box.width, box.height * aspect);
  const height = width / aspect;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const u = (cx - full.x) / full.width;
  const v = (cy - full.y) / full.height;
  return panImage(box, { x: cx - u * width, y: cy - v * height, width, height }, 0, 0);
}

/** The largest box of a ratio around the current box centre that fits on the picture. */
export function fitRatio(box: Rect, full: Rect, ratio: number): Rect {
  const r = ratio > 0 ? ratio : full.width / full.height;
  const width = Math.min(full.width, full.height * r, Math.max(box.width, box.height * r));
  const height = width / r;
  return {
    x: clamp(box.x + box.width / 2 - width / 2, full.x, full.x + full.width - width),
    y: clamp(box.y + box.height / 2 - height / 2, full.y, full.y + full.height - height),
    width,
    height,
  };
}

/** A quarter turn clockwise of the window and the picture, about the window centre. */
export function turnImage(item: ImageFields) {
  const crop = item.crop ?? WHOLE;
  return {
    x: item.x + (item.width - item.height) / 2,
    y: item.y + (item.height - item.width) / 2,
    width: item.height,
    height: item.width,
    imageTurn: ((item.imageTurn ?? 0) + 1) % 4,
    // Flips act on the turned picture; turning a mirrored picture mirrors it on the other axis.
    flipX: item.flipY,
    flipY: item.flipX,
    crop: { x: 1 - crop.y - crop.height, y: crop.x, width: crop.height, height: crop.width },
  };
}

export function flipImage(item: ImageFields, axis: 'x' | 'y') {
  const crop = item.crop ?? WHOLE;
  return axis === 'x'
    ? { flipX: !item.flipX, crop: { ...crop, x: 1 - crop.x - crop.width } }
    : { flipY: !item.flipY, crop: { ...crop, y: 1 - crop.y - crop.height } };
}

/** The centred crop of a picture of `aspect` that fills a box of `boxAspect`. */
export function coverCrop(boxAspect: number, aspect: number): Crop {
  return boxAspect > aspect
    ? { x: 0, y: (1 - aspect / boxAspect) / 2, width: 1, height: aspect / boxAspect }
    : { x: (1 - boxAspect / aspect) / 2, y: 0, width: boxAspect / aspect, height: 1 };
}
