import type { ViewBox } from 'components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtPoint } from '../fixture';

// The point uses the table's material coordinates (Y up). The sheet viewBox
// and the upright label use SVG coordinates (Y down).
export function fitPointLabel(
  box: ViewBox,
  point: ShirtPoint,
  unit: number,
  width: number,
  offset: ShirtPoint,
): ShirtPoint | undefined {
  const left = box.x - point.x;
  const top = box.y + point.y;
  const epsilon = 1e-6 * unit;
  if (left > epsilon || left + box.w < -epsilon || top > epsilon || top + box.h < -epsilon) return;
  const pad = 3 * unit;
  const height = 17 * unit;
  const xMin = left + pad;
  const xMax = left + box.w - pad - width;
  const yMin = top + pad;
  const yMax = top + box.h - pad - height;
  if (xMax < xMin || yMax < yMin) return;
  // Keep the label on the same side of the outline whenever possible.
  const fit = {
    x: Math.max(xMin, Math.min(xMax, offset.x)),
    y: Math.max(yMin, Math.min(yMax, offset.y)),
  };
  // A long ID may fit only above or below the handle.
  if (
    fit.x < 10 * unit &&
    fit.x + width > -10 * unit &&
    fit.y < 10 * unit &&
    fit.y + height > -10 * unit
  ) {
    if (offset.y >= 0 && yMax >= 10 * unit) fit.y = 10 * unit;
    else if (yMin <= -27 * unit) fit.y = -27 * unit;
    else if (yMax >= 10 * unit) fit.y = 10 * unit;
    else if (xMax >= 10 * unit) fit.x = 10 * unit;
    else if (xMin <= -10 * unit - width) fit.x = -10 * unit - width;
    else return;
  }
  return fit;
}
