import { dist } from 'lib/grade-map/geom';
import {
  cadTableNotchGroupAnchors,
  scaleCadTableNotch,
  type CadTableNotch,
} from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import type { ShirtPoint } from '../fixture';

type Segment = readonly [ShirtPoint, ShirtPoint];
type Shape = NonNullable<CadTableNotch['authoredGroup']>['shape'];

export function notchLabel(shape?: Shape) {
  return shape === 'double'
    ? 'Double notch'
    : shape === 'triple'
      ? 'Triple notch'
      : shape === 'v'
        ? 'V-notch'
        : 'Notch';
}

// Keep short marks readable in overview, but never shrink measured geometry in Lens.
const displayScale = (length: number, unit: number) =>
  length ? Math.max(1, (10 * unit) / length) : 1;

// Scale about the group's centre, including the space between the strokes.
// Scaling each arm about its own start would split the tip of a V.
export function notchGlyphs(notches: readonly CadTableNotch[], unit: number) {
  const groups = cadTableNotchGroupAnchors(notches);
  return notches.map(({ seg, authoredGroup }) => {
    const group = authoredGroup && groups.get(authoredGroup.groupId);
    const anchor = group?.anchor ?? seg[0];
    const length = group?.strokeLength ?? dist(...seg);
    const scale = displayScale(length, unit);
    return {
      transform:
        scale === 1
          ? undefined
          : `translate(${anchor.x} ${-anchor.y}) scale(${scale}) translate(${-anchor.x} ${anchor.y})`,
      points: scaleCadTableNotch(seg, scale, anchor),
      lengthMm: dist(...seg),
      label: notchLabel(authoredGroup?.shape),
    };
  });
}

export function previousStrokes(strokes: readonly Segment[], centre: ShirtPoint, unit: number) {
  const length = Math.max(...strokes.map((s) => dist(...s)));
  if (!length) return [];
  return strokes.map((s) => scaleCadTableNotch(s, displayScale(length, unit), centre));
}

// Keep the crosshair on the selected mark. When both drawings fit at the
// requested zoom, make room for the previous strokes without zooming out.
export function notchLensOrigin(
  centre: ShirtPoint,
  points: readonly ShirtPoint[],
  unit: number,
  width: number,
  height: number,
) {
  const place = (offsets: number[], size: number) => {
    const min = 16 - Math.min(0, ...offsets);
    const max = size - 16 - Math.max(0, ...offsets);
    if (max < min) return '50%';
    return (Math.max(min, Math.min(max, size / 2)) / size) * 100 + '%';
  };
  return {
    x: place(
      points.map((p) => (p.x - centre.x) / unit),
      width,
    ),
    y: place(
      points.map((p) => (centre.y - p.y) / unit),
      height,
    ),
  };
}
