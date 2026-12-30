import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

type Box = ReturnType<typeof bboxOf>;
export type SeamFootprint = { outline: Box; seam: Box };
const midX = (b: Box) => (b.maxX + b.minX) / 2;
const midY = (b: Box) => (b.maxY + b.minY) / 2;
const width = (b: Box) => b.maxX - b.minX;
const height = (b: Box) => b.maxY - b.minY;

// Keep native coordinates and handedness. Only move pieces on the paper.
// Opposite sides of a garment should face each other across the work area.
export function seamLayout(
  parts: SeamFootprint[],
  portrait: boolean,
  viewport?: { width: number; height: number; marked: boolean },
) {
  const vertical =
    portrait && parts.length > 1 && parts.every((p) => width(p.outline) > height(p.outline) * 1.12);
  const items = parts.map(({ outline, seam }, index) => ({
    index,
    outline,
    seam,
    extent: vertical ? height(outline) : width(outline),
    facing: vertical
      ? (midY(outline) - midY(seam)) / height(outline)
      : (midX(seam) - midX(outline)) / width(outline),
  }));
  if (items.length === 2 && items[1].facing > items[0].facing + 0.15) items.reverse();
  const longest = Math.max(1, ...parts.flatMap(({ outline: b }) => [width(b), height(b)]));
  const space = viewport && (vertical ? viewport.height : viewport.width);
  const label = vertical ? 42 : viewport?.marked ? 76 : 48;
  const reserved =
    2 * (vertical ? 28 : viewport?.marked ? 68 : 28) + Math.max(0, parts.length - 1) * label;
  // A dimension drawn between two facing seams must fit at the initial scale.
  const gap = Math.max(
    longest * 0.1,
    space && space > reserved + 100
      ? (label * items.reduce((sum, p) => sum + p.extent, 0)) / (space - reserved)
      : 0,
  );
  let at = 0;
  const paper: ShirtPoint[] = [],
    edges: ShirtPoint[] = [];
  const placed = items
    .map(({ index, outline, seam, extent }, order) => {
      const x = vertical ? -midX(seam) : at - outline.minX;
      const y = vertical ? at + outline.maxY : midY(seam);
      at += extent + gap;
      const corners = (b: Box) => [
        { x: b.minX + x, y: y - b.maxY },
        { x: b.maxX + x, y: y - b.minY },
      ];
      paper.push(...corners(outline));
      edges.push(...corners(seam));
      return { index, order, x, y };
    })
    .sort((a, b) => a.index - b.index);
  const frame = (corners: ShirtPoint[]) => {
    const b = bboxOf(corners.length ? corners : [{ x: 0, y: 0 }]);
    return { x: midX(b), y: midY(b), w: Math.max(width(b), 1), h: Math.max(height(b), 1) };
  };
  return { placed, paper: frame(paper), edges: frame(edges), vertical };
}

// Fit one world rectangle, including a screen-space margin for end markers
// and distances. A user zoom then moves this single camera, never a piece.
export function seamCamera(
  layout: ReturnType<typeof seamLayout>,
  width: number,
  height: number,
  close: boolean,
  marked: boolean,
) {
  const rect = close ? layout.edges : layout.paper;
  const marginX = Math.min(width * 0.15, marked ? 68 : close ? 42 : 28);
  const marginY = Math.min(height * 0.17, close ? 42 : 28);
  const unit = Math.max(rect.w / (width - 2 * marginX), rect.h / (height - 2 * marginY));
  return { frame: { ...rect, w: width * unit, h: height * unit }, unit };
}
