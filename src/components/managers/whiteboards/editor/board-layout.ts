import { clampZoom, worldToScreen, type Camera, type Rect, type Size } from '../model/camera';

// Convert the initial tap to a visible object by moving only the camera.
// A deliberate drag never goes through this function.
export function revealInsertion(camera: Camera, item: Rect, area: Rect): Camera {
  if (area.width <= 0 || area.height <= 0) return camera;
  const zoom = clampZoom(Math.min(camera.zoom, area.width / item.width, area.height / item.height));
  const anchor = worldToScreen(camera, item);
  const x = clamp(anchor.x, area.x, area.x + area.width - item.width * zoom);
  const y = clamp(anchor.y, area.y, area.y + area.height - item.height * zoom);
  if (zoom === camera.zoom && x === anchor.x && y === anchor.y) return camera;
  return { zoom, x: item.x - x / zoom, y: item.y - y / zoom };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

// The panel uses a centered horizontal origin. Try the sides when a short
// landscape viewport leaves no room above or below the selected object.
export function propertyPosition(
  frame: Rect,
  bar: Size,
  area: Rect,
  gap: number,
  label?: { y: number; height: number },
) {
  const half = bar.width / 2;
  const right = area.x + area.width;
  const last = area.y + area.height - bar.height;
  const x = clamp(frame.x + frame.width / 2, area.x + half, right - half);
  const above = Math.min(frame.y - gap, label ? label.y - gap : Infinity) - bar.height;
  const below = Math.max(frame.y + frame.height, label ? label.y + label.height : -Infinity) + gap;
  if (above >= area.y) return { x, y: Math.min(last, above) };
  if (below <= last) return { x, y: Math.max(area.y, below) };
  const y = clamp(frame.y + (frame.height - bar.height) / 2, area.y, last);
  const leftEdge = frame.x - gap;
  const rightEdge = frame.x + frame.width + gap;
  if (rightEdge + bar.width <= right) return { x: rightEdge + half, y };
  if (leftEdge - bar.width >= area.x) return { x: leftEdge - half, y };
  // Keep the control on the edge with less overlap. A tall text editor
  // needs the lower edge free so that its caret can keep moving down.
  return { x, y: area.y - above <= below - last ? area.y : Math.max(area.y, last) };
}

// A 44px table grip sits 24px outside the grid. Leave room for it plus
// a gap to the floating toolbar, including after a row or column is added.
export const TABLE_CLEARANCE = 54;
export function tableEditArea(size: Size, top: number, dock: number, bar: number): Rect {
  const x = TABLE_CLEARANCE;
  const y = top + bar + TABLE_CLEARANCE;
  return { x, y, width: size.width - x - 12, height: size.height - y - dock - 8 };
}
