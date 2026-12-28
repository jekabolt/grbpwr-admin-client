import { useRef, useState, type PointerEvent } from 'react';
import { simplifyPath } from 'components/managers/tech-card/annotation/geometry';
import type { Point } from '../model/camera';
import {
  anchorAt,
  createObject,
  isConnector,
  type BoardObject,
  type DrawingTool,
} from '../model/objects';
import type { Tool } from './use-camera';

export function useDrawing(
  items: BoardObject[],
  author: string,
  commit: (item: BoardObject) => void,
  selectStroke: (item: BoardObject) => void,
) {
  const stroke = useRef<{
    pointer: number;
    item: BoardObject;
    points: Point[];
    tap?: { hit: BoardObject; x: number; y: number; threshold: number };
  } | null>(null);
  const [preview, setPreview] = useState<BoardObject | null>(null);
  /** `style` is the tray's choice for this tool: colour, width, tape. */
  function begin(
    e: PointerEvent<SVGSVGElement | HTMLButtonElement>,
    p: Point,
    tool: Tool,
    style: Pick<BoardObject, 'stroke' | 'strokeWidth' | 'tape'> = {},
  ) {
    if (!['marker', 'highlighter', 'tape'].includes(tool) && !isConnector(tool)) return false;
    const item = { ...createObject('drawing', p, author), ...style };
    item.drawing = tool as DrawingTool;
    if (isConnector(tool)) item.startAnchor = anchorAt(items, p);
    // A tap on existing ink picks it. Only a drag starts a new stroke across it.
    const id = (e.target as Element).closest('[data-object]')?.getAttribute('data-object');
    const hit = id && !isConnector(tool) ? items.find((o) => o.id === id) : undefined;
    const tap =
      hit?.kind === 'drawing' && !hit.locked && !isConnector(hit.drawing)
        ? { hit, x: e.clientX, y: e.clientY, threshold: e.pointerType === 'touch' ? 8 : 4 }
        : undefined;
    stroke.current = { pointer: e.pointerId, item, points: [p], tap };
    e.currentTarget.setPointerCapture(e.pointerId);
    return true;
  }
  function update(e: PointerEvent<SVGSVGElement | HTMLButtonElement>, point: Point, done: boolean) {
    const s = stroke.current;
    if (!s || s.pointer !== e.pointerId) return false;
    if (s.tap) {
      const { hit, x, y, threshold } = s.tap;
      if (Math.hypot(e.clientX - x, e.clientY - y) < threshold) {
        if (done) {
          cancel();
          selectStroke(hit);
        }
        return true;
      }
      s.tap = undefined;
    }
    const first = s.points[0];
    const line = isConnector(s.item.drawing);
    if (line || e.shiftKey) {
      s.points =
        s.item.drawing === 'elbow' ? [first, { x: point.x, y: first.y }, point] : [first, point];
    } else s.points.push(point);
    const points = done ? simplifyPath(s.points, 0.5) : s.points;
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    const width = Math.max(1, Math.max(...xs) - x),
      height = Math.max(1, Math.max(...ys) - y);
    const item = {
      ...s.item,
      x,
      y,
      width,
      height,
      points: points.map((p) => ({ x: (p.x - x) / width, y: (p.y - y) / height })),
    };
    if (done) {
      if (line) item.endAnchor = anchorAt(items, point);
      commit(item);
      cancel();
    } else setPreview(item);
    return true;
  }
  function cancel() {
    stroke.current = null;
    setPreview(null);
  }
  return { begin, update, cancel, preview };
}
