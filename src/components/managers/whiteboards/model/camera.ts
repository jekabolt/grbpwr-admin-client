// The camera: the only place that converts between screen and world coordinates. Pure — no React,
// no DOM — so the probe can run it in node and every later tool (sticky placement, selection box,
// connectors) asks the same two functions instead of redoing `/ zoom` by hand.
//
// `x`, `y` are the WORLD point at the viewport's top-left corner; `zoom` is screen px per world
// px. Screen points are relative to the viewport, not to the page.

import {
  fitView,
  fromWorld,
  toWorld,
  zoomAt as zoomCanvas,
  type View,
} from 'components/managers/tech-card/components/canvas-view';

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Camera = { x: number; y: number; zoom: number };

/** Far enough to fit a board of about 400,000 units, such as an imported FigJam one. */
export const MIN_ZOOM = 0.002;
export const MAX_ZOOM = 4;
/** The stops the − / + buttons walk through; a wheel zoom lands anywhere in between. */
export const ZOOM_STOPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;
/** Screen px left around the content when fitting. */
export const FIT_PADDING = 64;

// Keep the world point under the midpoint of the two fingers, even at the zoom limits.
export function pinchCamera(camera: Camera, before: [Point, Point], after: [Point, Point]): Camera {
  const midpoint = ([a, b]: [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const span = ([a, b]: [Point, Point]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const from = midpoint(before);
  const to = midpoint(after);
  return panBy(
    zoomAt(camera, from, (camera.zoom * span(after)) / span(before)),
    to.x - from.x,
    to.y - from.y,
  );
}

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

const viewportOrigin = { left: 0, top: 0 };

function asView(camera: Camera): View {
  return { pan: { x: -camera.x * camera.zoom, y: -camera.y * camera.zoom }, zoom: camera.zoom };
}

function asCamera(view: View): Camera {
  return { x: -view.pan.x / view.zoom, y: -view.pan.y / view.zoom, zoom: view.zoom };
}

export function screenToWorld(camera: Camera, p: Point): Point {
  return toWorld(p.x, p.y, viewportOrigin, asView(camera));
}

export function worldToScreen(camera: Camera, p: Point): Point {
  return fromWorld(p.x, p.y, viewportOrigin, asView(camera));
}

/** Move the view by a screen delta (a drag of +dx moves the world right, so the camera left). */
export function panBy(camera: Camera, dx: number, dy: number): Camera {
  return { ...camera, x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom };
}

/** Zoom so that the world point under `anchor` (a screen point) stays under it. */
export function zoomAt(camera: Camera, anchor: Point, nextZoom: number): Camera {
  return asCamera(
    zoomCanvas(asView(camera), nextZoom / camera.zoom, anchor.x, anchor.y, MAX_ZOOM, MIN_ZOOM),
  );
}

/** The next stop up (`dir` 1) or down (-1) from the current zoom, never the same value. */
export function zoomStop(zoom: number, dir: 1 | -1): number {
  const eps = 1e-6;
  if (dir > 0) return ZOOM_STOPS.find((s) => s > zoom + eps) ?? MAX_ZOOM;
  return [...ZOOM_STOPS].reverse().find((s) => s < zoom - eps) ?? MIN_ZOOM;
}

/** The world rectangle the viewport shows. */
export function visibleWorld(camera: Camera, viewport: Size): Rect {
  return {
    x: camera.x,
    y: camera.y,
    width: viewport.width / camera.zoom,
    height: viewport.height / camera.zoom,
  };
}

/** A camera that puts world `point` in the middle of the viewport at `zoom`. */
export function centerOn(point: Point, viewport: Size, zoom = 1): Camera {
  const z = clampZoom(zoom);
  return { x: point.x - viewport.width / 2 / z, y: point.y - viewport.height / 2 / z, zoom: z };
}

/**
 * Fit `bounds` into the viewport with `FIT_PADDING` around it, never past 100% — a single sticky
 * should not fill the screen at 400%. No bounds (an empty whiteboard) centres the origin at 100%.
 */
export function fitBounds(bounds: Rect | null, viewport: Size): Camera {
  const center = bounds
    ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    : { x: 0, y: 0 };
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return centerOn(center, viewport, 1);
  return asCamera(
    fitView(
      { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height },
      { w: viewport.width, h: viewport.height },
      { minZoom: MIN_ZOOM, maxZoom: 1, inset: FIT_PADDING },
    ),
  );
}

/**
 * Wheel delta → zoom factor. `deltaMode` 1 is lines (Firefox with a mouse wheel), so it is scaled
 * to pixels first; trackpad pinch arrives as small pixel deltas with ctrlKey set. The exponent keeps
 * zoom-in and zoom-out symmetric: +d then −d returns to the same zoom.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaY;
  return Math.exp(-px * 0.01);
}

/** The dot grid's spacing on screen: 24 world px, doubled while it would be denser than 12 px. */
export function gridStep(zoom: number, base = 24): number {
  let step = base * zoom;
  while (step < 12) step *= 2;
  return step;
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
/** A corner, or one side: FigJam resizes from both. */
export type Handle = Corner | 'n' | 'e' | 's' | 'w';

// Leave room in the centre to pan even when the frame is smaller than three targets.
// Grow the corners outwards and narrow only the strip between them.
export function handleTarget(box: Rect, handle: Handle, zoom: number, alongEdge = false): Rect {
  const size = 44 / zoom;
  function axis(origin: number, length: number, low: string, high: string) {
    const inset = Math.min(size / 2, length / 4);
    if (handle.includes(low)) return [origin + inset - size, size];
    if (handle.includes(high)) return [origin + length - inset, size];
    const span = alongEdge ? length - 2 * inset : Math.min(size, length / 2);
    return [origin + (length - span) / 2, span];
  }
  const [x, width] = axis(box.x, box.width, 'w', 'e');
  const [y, height] = axis(box.y, box.height, 'n', 's');
  return { x, y, width, height };
}

// Project the pointer movement onto the diagonal. A sideways drag can shrink
// the drawing, and a tiny deviation on a nearly flat line cannot stretch it.
export function scaleDrawing(frame: Rect, corner: Handle, dx: number, dy: number): Rect {
  const { x, y, width, height } = frame;
  const west = corner.includes('w');
  const north = corner.includes('n');
  const length = Math.max(width, height);
  if (!length) return frame;
  const delta = (west ? -dx : dx) * width + (north ? -dy : dy) * height;
  const scale = Math.max(1 / length, 1 + delta / (width ** 2 + height ** 2));
  return {
    x: west ? x + width * (1 - scale) : x,
    y: north ? y + height * (1 - scale) : y,
    width: width * scale,
    height: height * scale,
  };
}

/**
 * The frame after one handle is dragged by (dx, dy): the opposite side stays put, a side handle
 * changes only its own axis, no side shrinks below `min`, and `uniform` (Shift in FigJam) keeps
 * the proportions by the larger scale.
 */
export function resizeFrame(
  frame: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  uniform = false,
  min = 32,
): Rect {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const across = west || handle.includes('e');
  const down = north || handle.includes('s');
  let width = across ? Math.max(min, frame.width + (west ? -dx : dx)) : frame.width;
  let height = down ? Math.max(min, frame.height + (north ? -dy : dy)) : frame.height;
  if (uniform) {
    const scale = Math.max(across ? width / frame.width : 0, down ? height / frame.height : 0);
    width = frame.width * scale;
    height = frame.height * scale;
  }
  return {
    x: west ? frame.x + frame.width - width : frame.x,
    y: north ? frame.y + frame.height - height : frame.y,
    width,
    height,
  };
}
